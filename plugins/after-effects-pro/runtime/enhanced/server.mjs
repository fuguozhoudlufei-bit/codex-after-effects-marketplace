import sdk from '../vendor/sdk.cjs';
import { buildBootstrap } from './bootstrap.mjs';
const { McpServer, StdioServerTransport, z } = sdk;
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { access, open, mkdir, writeFile, readFile, rename, stat, lstat, mkdtemp, chmod, link, unlink } from 'node:fs/promises';
import path from 'node:path';
import { BridgeQueue } from './queue.mjs';
import { discover } from './discovery.mjs';

const queue = new BridgeQueue();
const server = new McpServer({ name: 'after-effects-pro', version: '1.0.0' });
const absolutePath = z.string().max(4096).refine(p => path.isAbsolute(p), 'Must be an absolute path');
const aepPath = absolutePath.refine(p => /\.aep$/i.test(p), 'Must end in .aep');
const footagePath = absolutePath.refine(p => /\.(png|jpe?g|tiff?|psd|exr|webp|mov|mp4|m4v|mxf|avi|wav|aif|aiff|mp3|m4a)$/i.test(p), 'Choose a supported image, video or audio file');
const moviePath = absolutePath.refine(p => /\.(mov|mp4)$/i.test(p) && !/[\[\]*?#%]/.test(path.basename(p)), 'Use a new, literal .mov or .mp4 path; sequences require a separately reviewed script');
const reply = result => ({ content: [{ type: 'text', text: JSON.stringify(result) }], isError: ['error', 'disconnected', 'incompatible'].includes(result.status) });
const readTools = new Set(['inspect-project', 'inspect-composition', 'bridge-status', 'list-installations', 'get-request', 'get-render']);
const canReplace = new Set(['set-transform-keyframe', 'render-composition']);
const externalResources = new Set(['list-installations', 'launch-bridge', 'import-footage', 'save-project', 'render-composition', 'render-project']);
function tool(name, description, schema, callback) {
  const annotations = { readOnlyHint: readTools.has(name), destructiveHint: canReplace.has(name), openWorldHint: externalResources.has(name) };
  server.registerTool(name, { description, inputSchema: schema, annotations }, async args => {
    try { return reply(await callback(args)); }
    catch (error) { return reply({ status: 'error', error: error.message }); }
  });
}
async function run(command, args) { const id = await queue.submit(command, args); return queue.wait(id); }
const id = z.number().int().positive();
const name = z.string().min(1).max(255);
const amount = z.number().finite().min(-100000).max(100000);
const xy = z.array(amount).length(2);
const rgb = z.array(z.number().min(0).max(1)).length(3).describe('RGB channels in the range 0–1');
tool('inspect-project', 'Read the current saved path, dirty state, item count, composition IDs, color settings and render queue count.', {}, () => run('inspectProject', {}));
tool('inspect-composition', 'Read layers by stable ID with transform key counts and native effect names. Results are paginated.', { compId: id, offset: z.number().int().nonnegative().default(0), limit: z.number().int().min(1).max(100).default(50) }, a => run('inspectComposition', a));
tool('list-render-templates', 'List native render and output templates. Adds and then removes one temporary render item; this may set the project dirty flag.', { compId: id }, a => run('listRenderTemplates', a));
tool('create-composition', 'Add a new composition to the current project. Returns the new stable composition ID.', { name, width: z.number().int().min(4).max(30000), height: z.number().int().min(4).max(30000), duration: z.number().positive().max(10800), frameRate: z.number().min(1).max(99), background: rgb.optional() }, a => run('createComposition', a));
tool('create-text-layer', 'Add editable point text to one composition, using a PostScript font name, RGB color and a position in pixels.', { compId: id, text: z.string().min(1).max(8192), name: name.optional(), font: name.optional(), fontSize: z.number().min(1).max(1296), color: rgb, position: xy }, a => run('createTextLayer', a));
tool('create-shape-layer', 'Add an editable filled rectangle or ellipse to a composition. Size and position are two-dimensional pixels.', { compId: id, name, shape: z.enum(['rectangle', 'ellipse']), size: z.array(z.number().positive().max(30000)).length(2), position: xy, color: rgb }, a => run('createShapeLayer', a));
tool('set-transform-keyframe', 'Set one transform key by composition/layer ID at the supplied time, in seconds. Updates an existing key at the same time. Optional easeInfluence sets zero-speed Bezier easing.', { compId: id, layerId: id, property: z.enum(['position','scale','rotation','opacity']), time: z.number().nonnegative().max(10800), value: z.union([amount, z.array(amount).min(2).max(3)]), easeInfluence: z.number().min(0.1).max(100).optional() }, a => run('setTransformKeyframe', a));
tool('apply-gaussian-blur', 'Add a native Gaussian Blur effect to the specified layer and read back the radius in pixels.', { compId: id, layerId: id, radius: z.number().min(0).max(1000) }, a => run('applyGaussianBlur', a));
tool('get-request', 'Read a durable request. Pending/running is not proof of failure. Never resubmit an uncertain mutation; inspect the project and request first.', { id: z.string() }, a => queue.status(a.id));
tool('bridge-status', 'Read bridge heartbeat without enqueuing work. A stale heartbeat can mean AE is busy, modal, stopped, or disconnected; do not infer that a mutation failed.', {}, () => queue.heartbeat());
tool('list-installations', 'Discover installed AE versions and their native aerender paths.', {}, async () => ({ installations: await discover() }));
tool('launch-bridge', 'Launch the reviewed bridge in AE. Requires user-approved scripting file/network access and, on macOS, Automation access. Does not install Startup scripts. Do not relaunch while a mutation or render may be active.', { year: z.number().int().min(2024).optional() }, async a => {
  const current = await queue.heartbeat();
  if (current.status === 'connected') return current;
  if (current.status === 'incompatible') throw new Error(current.message);
  if (current.status === 'busy') throw new Error('Bridge has running or unresolved work; inspect and recover it before launch. A stale busy heartbeat is not permission to reset a task.');
  const installation = (await discover()).find(i => !a.year || i.year === a.year);
  if (!installation) throw new Error('No matching After Effects installation');
  const script = fileURLToPath(new URL('../build/ae-mcp-v2.jsx', import.meta.url));
  await access(script); await queue.init();
  const bootstrap = path.join(queue.root, `bootstrap-${randomUUID()}.jsx`);
  const conflictMarker = bootstrap + '.conflict';
  const jsx = buildBootstrap(queue.root, script, conflictMarker);
  await writeFile(bootstrap, jsx, { flag: 'wx', mode: 0o600 });
  if (process.platform === 'darwin') {
    const application = path.join(installation.base, `Adobe After Effects ${installation.year}.app`);
    await promisify(execFile)('/usr/bin/osascript', ['-e', 'on run argv\nset appPath to item 1 of argv\nset scriptPath to item 2 of argv\ntell application appPath to «event miscfile» (POSIX file scriptPath)\nend run', application, bootstrap], { timeout: 30000 });
  } else if (process.platform === 'win32') {
    const executable = path.join(installation.base, 'Support Files', 'AfterFX.exe');
    const child = spawn(executable, ['-r', bootstrap], { detached: true, stdio: 'ignore', shell: false });
    await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); }); child.unref();
  } else throw new Error('After Effects is supported on macOS and Windows');
  try {
    await access(conflictMarker);
    throw new Error('Another AE MCP bridge is active in this AE process with a different queue. Finish its work, save the project and restart AE before switching, then launch the public bridge using its dedicated queue.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return queue.heartbeat();
});
tool('import-footage', 'Import a local file or image sequence; optionally add to a composition by stable ID.', { path: footagePath, sequence: z.boolean().default(false), compId: z.number().int().positive().optional() }, a => run('importFootage', a));
tool('save-project', 'Save the current project to a NEW absolute .aep path. Existing paths are refused; use a new version for every checkpoint.', { path: aepPath }, a => run('saveProject', a));
tool('render-composition', 'Render a comp in AE to a NEW literal movie path. Enumerate local templates first. Preserves other queue selections. Poll get-request after pending; never repeat a timed-out render.', { compId: z.number().int().positive(), outputPath: moviePath, renderTemplate: z.string().optional(), outputTemplate: z.string().optional() }, a => run('renderComposition', a));

const renders = new Map();
async function renderDirectory() {
  await queue.init();
  const dir = path.join(queue.root, 'render-jobs');
  await mkdir(dir, { mode: 0o700 });
  return dir;
}
async function ensureRenderDirectory() {
  try { return await renderDirectory(); }
  catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const dir = path.join(queue.root, 'render-jobs');
    const info = await lstat(dir);
    if (!info.isDirectory() || info.isSymbolicLink() || (process.platform !== 'win32' && (info.mode & 0o077))) throw new Error('Render job directory must be a private real directory');
    return dir;
  }
}
async function persistJob(job) {
  const dir = await ensureRenderDirectory();
  const target = path.join(dir, `${job.id}.json`);
  const tmp = `${target}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(job), { mode: 0o600, flag: 'wx' });
  await rename(tmp, target);
}
async function newOutput(outputPath) {
  try { await lstat(outputPath); throw new Error('Output already exists, including a symlink'); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  const info = await stat(path.dirname(outputPath));
  if (!info.isDirectory()) throw new Error('Output parent must be an existing directory');
}
tool('render-project', 'Start the installed native aerender for a saved AEP. Render into a private staging directory, then atomically publish a NEW movie path without replacing existing files. Status is recorded to disk; persistence failures are reported. Interrupted jobs are never automatically replayed.', { projectPath: aepPath, composition: z.string().min(1), outputPath: moviePath, year: z.number().int().min(2024).optional(), outputTemplate: z.string().optional(), renderTemplate: z.string().optional() }, async a => {
  await access(a.projectPath); await newOutput(a.outputPath);
  const installation = (await discover()).find(i => !a.year || i.year === a.year);
  if (!installation) throw new Error('No matching installed aerender');
  const id = randomUUID(), dir = await ensureRenderDirectory();
  const logPath = path.join(dir, `${id}.log`);
  const job = { id, status: 'starting', logPath, outputPath: a.outputPath, projectPath: a.projectPath, createdAt: new Date().toISOString(), executable: installation.aerender };
  renders.set(id, job);
  let log;
  const pendingEvents = [];
  const update = change => {
    Object.assign(job, change);
    const snapshot = { ...job };
    const previous = pendingEvents.at(-1) || Promise.resolve();
    const next = previous.then(() => persistJob(snapshot)).catch(e => {
      job.persistenceError = e.message;
      process.stderr.write(`Render status persistence failed for ${job.id}: ${e.message}\n`);
    });
    pendingEvents.push(next);
    return next;
  };
  try {
    // Same-parent staging keeps hard-link publication on the output filesystem.
    // link() is exclusive: a late or concurrent destination can never be replaced.
    job.stagingDirectory = await mkdtemp(path.join(path.dirname(a.outputPath), '.ae-mcp-render-'));
    await chmod(job.stagingDirectory, 0o700);
    job.stagingPath = path.join(job.stagingDirectory, path.basename(a.outputPath));
    log = await open(logPath, 'wx', 0o600);
    await persistJob(job); // Do not start an unrecorded native render.
    const argv = ['-project', a.projectPath, '-comp', a.composition, '-output', job.stagingPath];
    if (a.outputTemplate) argv.push('-OMtemplate', a.outputTemplate);
    if (a.renderTemplate) argv.push('-RStemplate', a.renderTemplate);
    const child = spawn(installation.aerender, argv, { stdio: ['ignore', log.fd, log.fd], shell: false });
    child.once('spawn', () => { void update({ status: 'running', pid: child.pid }); });
    child.once('error', e => { void update({ status: 'error', error: e.message, finishedAt: new Date().toISOString() }); });
    child.once('close', async (code, signal) => {
      if (job.status === 'error') return;
      let bytes = 0;
      try {
        const output = await lstat(job.stagingPath);
        bytes = output.size;
        if (code !== 0) throw new Error(`aerender exited with code ${code}, signal ${signal}`);
        if (!output.isFile() || bytes === 0) throw new Error('aerender did not create a nonempty regular movie file');
        await link(job.stagingPath, job.outputPath);
        let cleanupWarning;
        try { await unlink(job.stagingPath); }
        catch (e) { cleanupWarning = `Movie published; staging cleanup failed: ${e.message}`; }
        await update({ status: 'completed', published: true, exitCode: code, signal, bytes, cleanupWarning, finishedAt: new Date().toISOString(), validation: 'Process and file only; decode and visual review are still required' });
      } catch (error) {
        // Keep any staged output for inspection. Never fall back to replacing rename/copy.
        await update({ status: 'error', published: false, error: error.message, exitCode: code, signal, bytes, finishedAt: new Date().toISOString(), recovery: 'Inspect the log and stagingPath. The requested output was not replaced; do not replay automatically.' });
      }
    });
  } catch (error) {
    await update({ status: 'error', error: error.message, finishedAt: new Date().toISOString(), recovery: 'Startup failed; inspect stagingDirectory and logPath. No automatic retry.' });
  } finally {
    if (log) {
      try { await log.close(); }
      catch (error) { job.logCloseError = error.message; process.stderr.write(`Render log close failed for ${job.id}: ${error.message}\n`); }
    }
  }
  return { ...job };
});
tool('get-render', 'Read a render job. After server restart, starting/running becomes indeterminate; inspect its log/output and AE before any retry. Completed does not imply visual quality.', { id: z.string().uuid() }, async a => {
  if (renders.has(a.id)) return renders.get(a.id);
  const dir = await ensureRenderDirectory();
  let job;
  try { job = JSON.parse(await readFile(path.join(dir, `${a.id}.json`), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return { status: 'unknown', id: a.id }; throw e; }
  if (['starting', 'running'].includes(job.status)) return { ...job, status: 'indeterminate', previousStatus: job.status, message: 'MCP restarted. Do not auto-replay. Inspect native process, log and output.' };
  return job;
});
await server.connect(new StdioServerTransport());
