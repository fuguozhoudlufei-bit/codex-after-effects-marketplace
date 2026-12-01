import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile, chmod, stat, readdir } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import fs from 'node:fs';
import { BridgeQueue } from '../enhanced/queue.mjs';
import { buildBootstrap } from '../enhanced/bootstrap.mjs';

const launcher = fileURLToPath(new URL('../../scripts/start-mcp.sh', import.meta.url));
const bridge = (await readFile(new URL('../build/ae-mcp-v2.jsx', import.meta.url), 'utf8')).replace(/^#target[^\n]*\n/, '');
const edition = 'after-effects-pro/v1';
function temporary() { return mkdtemp(path.join(os.tmpdir(), 'after effects pro ')); }

test('distributed launcher, real MCP schemas and non-live queue', { timeout: 15000 }, async () => {
  const root = await temporary();
  const p = spawn('/bin/sh', [launcher], { cwd: root, env: { PATH: path.dirname(process.execPath) + ':/usr/bin:/bin', AE_MCP_ROOT: root }, stdio: ['pipe','pipe','inherit'] });
  const lines = createInterface({ input: p.stdout })[Symbol.asyncIterator]();
  let sequence = 0;
  function send(data) { p.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n'); }
  async function rpc(method, params) {
    send({ id: ++sequence, method, params });
    for await (const line of { [Symbol.asyncIterator]: () => ({ next: () => lines.next() }) }) {
      const msg = JSON.parse(line);
      if (msg.id === sequence) return msg;
    }
    throw new Error('MCP closed before response');
  }
  try {
    const init = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name:'public-edition-test',version:'1' } });
    assert.equal(init.result.serverInfo.name, 'after-effects-pro');
    send({method:'notifications/initialized'});
    const { result } = await rpc('tools/list', {});
    const tools = new Map(result.tools.map(t => [t.name,t]));
    const listed = ['apply-gaussian-blur','bridge-status','create-composition','create-shape-layer','create-text-layer','get-render','get-request',
      'import-footage','inspect-composition','inspect-project','launch-bridge','list-installations','list-render-templates','render-composition','render-project','save-project','set-transform-keyframe'];
    assert.deepEqual([...tools.keys()].sort(), listed.sort());
    for (const t of tools.values()) for (const hint of ['readOnlyHint','destructiveHint','openWorldHint']) assert.equal(typeof t.annotations[hint], 'boolean');
    assert.equal(tools.get('inspect-project').annotations.readOnlyHint, true);
    assert.equal(tools.get('set-transform-keyframe').annotations.destructiveHint, true);
    assert.equal(tools.get('save-project').annotations.openWorldHint, true);
    assert.equal((await readdir(root)).length, 0, 'startup must not initialize queues or change projects');
    const call = (name, args) => rpc('tools/call', {name, arguments:args});
    for (const tool of tools.values()) {
      // Codex 0.139 skips a tool with tuple-style arrays while constructing model tool specifications.
      assert.doesNotMatch(JSON.stringify(tool.inputSchema), /"prefixItems"|"items":\[/);
    }
    for (const [tool, field] of [['create-shape-layer','size'],['create-shape-layer','position'],['create-text-layer','position']]) {
      const arr=tools.get(tool).inputSchema.properties[field];
      assert.equal(arr.type,'array'); assert.equal(arr.items.type,'number'); assert.equal(arr.minItems,2); assert.equal(arr.maxItems,2);
    }
    const keySpec=tools.get('set-transform-keyframe').inputSchema.properties.value;
    const keyArray=keySpec.anyOf.find(branch=>branch.type==='array');
    assert.equal(keyArray.items.type,'number'); assert.equal(keyArray.minItems,2); assert.equal(keyArray.maxItems,3);
    for (const value of [[],[100],[1,2,3,4]]) {
      const key=await call('set-transform-keyframe',{compId:1,layerId:1,property:'position',time:0,value});
      assert.equal(key.result.isError,true);
      assert.match(key.result.content[0].text,/Invalid arguments/);
    }
    const off = await call('bridge-status', {});
    assert.equal(JSON.parse(off.result.content[0].text).status, 'disconnected');
    assert.equal((await call('create-composition', {name:'Sample',width:0,height:720,duration:3,frameRate:30})).result.isError,true);
    const unsupported = await call('execute-jsx', {});
    assert.ok(unsupported.error || unsupported.result.isError);
    assert.equal((await call('import-footage', {path:'/tmp/not-media.jsx'})).result.isError,true);
    assert.equal((await readdir(path.join(root, 'pending'))).length,0);
  } finally {
    p.stdin.end();
  }
});

test('queue preserves existing permissions and refuses a foreign edition', async () => {
  const root = await temporary();
  const queue = new BridgeQueue(root);
  await chmod(root,0o755);
  await assert.rejects(queue.init(),/not private/);
  assert.equal((await stat(root)).mode & 0o777,0o755);
  await chmod(root,0o700);
  await queue.init();
  await writeFile(path.join(root,'heartbeat.json'),JSON.stringify({instanceId:'other',updatedAt:Date.now(),state:'idle'}));
  assert.equal((await queue.heartbeat()).status,'incompatible');
  await assert.rejects(queue.submit('inspectProject'),/incompatible/);
});

test('bootstrap preserves another active bridge even when the old path matches', () => {
  for (const priorRoot of ['/old','/new']) {
    let evaluated = false, marker;
    function Folder(p) { this.fsName=p; }
    function File(p) { this.fsName=p; }
    File.prototype.open=()=>true; File.prototype.close=()=>true;
    File.prototype.write=function() { marker=this.fsName; };
    const ctx={Folder,File,$:{global:{aeMcpV2Task:1,aeMcpRoot:priorRoot},evalFile(){evaluated=true;}}};
    vm.runInNewContext(buildBootstrap('/new','/plugin/bridge.jsx','/new/conflict').replace(/^#target[^\n]*\n/,''),ctx);
    assert.equal(evaluated,false);
    assert.equal(ctx.$.global.aeMcpRoot,priorRoot);
    assert.equal(marker,'/new/conflict');
  }
});

test('packaged AE bridge rejects unregistered commands, then serves a bounded project inspection', async () => {
  const root = await temporary(), queue = new BridgeQueue(root);
  await queue.init();
  function File(p) { this.fsName=p;this.name=path.basename(p); }
  Object.defineProperty(File.prototype,'exists',{get(){return fs.existsSync(this.fsName);}});
  File.prototype.open=function() {return true;}; File.prototype.close=function(){return true;};
  File.prototype.read=function(){return fs.readFileSync(this.fsName,'utf8');};
  File.prototype.write=function(data){fs.writeFileSync(this.fsName,data);return true;};
  File.prototype.copy=function(dst){fs.copyFileSync(this.fsName,dst);return true;};
  File.prototype.remove=function(){fs.unlinkSync(this.fsName);return true;};
  File.prototype.rename=function(name){fs.renameSync(this.fsName,path.join(path.dirname(this.fsName),name));return true;};
  function Folder(p){this.fsName=p;}
  Object.defineProperty(Folder.prototype,'exists',{get(){return fs.existsSync(this.fsName);}});
  Folder.prototype.getFiles=function(){return fs.readdirSync(this.fsName).filter(n=>n.endsWith('.json')).map(n=>new File(path.join(this.fsName,n)));};
  const app={version:'26.0', project:{file:null,dirty:false,numItems:0,renderQueue:{numItems:0,rendering:false}},
    scheduleTask:()=>1,cancelTask(){}};
  const $={global:{aeMcpRoot:root},writeln(){}};
  vm.runInNewContext(bridge,{File,Folder,app,$,CompItem:function(){}});
  assert.equal((await queue.heartbeat()).edition,edition);
  for (const name of ['executeJSX','setLayerExpression','run-command']) {
    const id=await queue.submit(name,{});$.global.aeMcpV2Tick();
    const result=await queue.status(id);
    assert.equal(result.status,'error');assert.match(result.error,/Unknown command/);
  }
  const id=await queue.submit('inspectProject',{});$.global.aeMcpV2Tick();
  const result=await queue.status(id);assert.equal(result.status,'completed');assert.equal(result.result.dirty,false);assert.deepEqual(result.result.compositions,[]);
});
