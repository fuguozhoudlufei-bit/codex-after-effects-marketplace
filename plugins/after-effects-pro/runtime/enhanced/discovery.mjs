import { readdir, access } from 'node:fs/promises';
import path from 'node:path';

export function yearFromName(name) {
  const match = /^Adobe After Effects (20\d{2})(?:\b|\.app)/.exec(name);
  return match && Number(match[1]) >= 2024 ? Number(match[1]) : null;
}
export async function discover(roots = process.platform === 'darwin' ? ['/Applications'] : [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Adobe')], platform = process.platform) {
  const installations = [];
  for (const root of roots) {
    let entries; try { entries = await readdir(root); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
    for (const name of entries) {
      const year = yearFromName(name); if (!year) continue;
      const base = path.join(root, name);
      const scripts = path.join(base, platform === 'darwin' ? 'Scripts' : 'Support Files/Scripts');
      const aerender = path.join(base, platform === 'darwin' ? 'aerender' : 'Support Files/aerender.exe');
      try { await access(scripts); await access(aerender); } catch { continue; }
      installations.push({ year, base, scripts, aerender });
    }
  }
  return installations.sort((a, b) => b.year - a.year);
}
