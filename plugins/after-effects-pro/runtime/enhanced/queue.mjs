import { mkdir, writeFile, rename, lstat, readdir, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';

const requestIdPattern = /^\d{13}-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const heartbeatMaxAgeMs = 10000;
const pendingLifetimeMs = 120000;
async function privateDirectory(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await lstat(directory);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`Unsafe bridge directory: ${directory}`);
  if (process.getuid && stat.uid !== process.getuid()) throw new Error(`Bridge directory has a different owner: ${directory}`);
  if (stat.mode & 0o077) throw new Error(`Bridge directory is not private: ${directory}. Choose a dedicated owner-only directory for AE_MCP_ROOT.`);
}
async function readRegularJSON(filename) {
  // O_NOFOLLOW rejects symbolic links on platforms that provide it.
  const handle = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 16 * 1024 * 1024) throw new Error('Invalid or oversized bridge JSON file');
    return JSON.parse(await handle.readFile('utf8'));
  } finally { await handle.close(); }
}
export class BridgeQueue {
  constructor(root = process.env.AE_MCP_ROOT || path.join(os.homedir(), 'Library', 'Application Support', 'after-effects-pro', 'bridge')) {
    if (!path.isAbsolute(root)) throw new Error('AE_MCP_ROOT must be an absolute path');
    this.root = path.resolve(root);
  }
  async init() {
    await privateDirectory(this.root);
    for (const directory of ['pending', 'running', 'results', 'quarantine']) await privateDirectory(path.join(this.root, directory));
  }
  async heartbeat() {
    await this.init();
    const unresolvedRunning = (await readdir(path.join(this.root, 'running'))).filter(name => name.endsWith('.json')).length;
    let heartbeat;
    // ExtendScript has no portable atomic replacement primitive. Retry a read
    // overlapping its short heartbeat write, but never interpret uncertainty as idle.
    for (let attempt = 0; attempt < 3; attempt++) {
      try { heartbeat = await readRegularJSON(path.join(this.root, 'heartbeat.json')); break; }
      catch (error) {
        if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
        if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 30));
      }
    }
    if (!heartbeat || typeof heartbeat.instanceId !== 'string' || !Number.isFinite(heartbeat.updatedAt) || !['idle', 'busy'].includes(heartbeat.state)) {
      return { status: unresolvedRunning ? 'busy' : 'disconnected', state: 'unknown', unresolvedRunning, message: 'No valid heartbeat. Inspect running requests before reconnecting.' };
    }
    if (heartbeat.edition !== 'after-effects-pro/v1') {
      return { status: 'incompatible', unresolvedRunning, message: 'This queue belongs to another bridge version. Select the dedicated After Effects Pro queue.' };
    }
    const ageMs = Date.now() - heartbeat.updatedAt;
    const fresh = ageMs >= -1000 && ageMs <= heartbeatMaxAgeMs;
    const status = heartbeat.state === 'busy' || unresolvedRunning ? 'busy' : fresh ? 'connected' : 'stale';
    return { ...heartbeat, status, ageMs, fresh, unresolvedRunning };
  }
  async submit(command, args = {}) {
    const heartbeat = await this.heartbeat();
    if (heartbeat.status !== 'connected') throw new Error(`Bridge is ${heartbeat.status}; inspect its state. Do not automatically replay mutations or restart a busy bridge.`);
    const createdAt = Date.now(), id = `${createdAt}-${randomUUID()}`;
    const target = path.join(this.root, 'pending', `${id}.json`);
    const request = { id, command, args, instanceId: heartbeat.instanceId, expectedProjectPath: heartbeat.projectPath || null, createdAt, expiresAt: createdAt + pendingLifetimeMs };
    await writeFile(`${target}.tmp`, JSON.stringify(request), { flag: 'wx', mode: 0o600 });
    await rename(`${target}.tmp`, target);
    return id;
  }
  async status(id) {
    if (!requestIdPattern.test(id)) throw new Error('Invalid request ID');
    await this.init();
    try {
      const result = await readRegularJSON(path.join(this.root, 'results', `${id}.json`));
      if (result.id !== id) throw new Error('Mismatched result ID');
      return result;
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    for (const state of ['running', 'pending', 'quarantine']) {
      try {
        const stat = await lstat(path.join(this.root, state, `${id}.json`));
        if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Unsafe request file');
        return { id, status: state };
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    return { id, status: 'unknown' };
  }
  async wait(id, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    do {
      const result = await this.status(id);
      if (!['pending', 'running'].includes(result.status)) return result;
      if (Date.now() >= deadline) return { ...result, message: 'Still queued or executing. Query get-request with this ID; do not resubmit.' };
      await new Promise(resolve => setTimeout(resolve, 100));
    } while (true);
  }
}
