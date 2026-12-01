import { build } from 'esbuild';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = fileURLToPath(new URL('.', import.meta.url));
const output = fileURLToPath(new URL('../vendor/', import.meta.url));
const result = await build({
  absWorkingDir: here, entryPoints: ['vendor-entry.mjs'], outfile: path.join(output, 'sdk.cjs'),
  bundle: true, platform: 'node', target: 'node22', format: 'cjs', charset: 'utf8', legalComments: 'eof', metafile: true,
});
const packages = new Set();
for (const input of Object.keys(result.metafile.inputs)) {
  const parts = input.split('/');
  const i = parts.lastIndexOf('node_modules');
  if (i >= 0) packages.add(parts.slice(0, i + (parts[i + 1].startsWith('@') ? 3 : 2)).join('/'));
}
let notices = '# Bundled third-party licenses\n';
for (const rel of [...packages].sort()) {
  const dir = path.join(here, rel);
  const pkg = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
  const files = (await readdir(dir)).filter(n => /^(license|licence|notice|copying|copyright)(\.|$)/i.test(n)).sort();
  if (!files.length) throw new Error('Missing license for ' + pkg.name);
  notices += '\n## ' + pkg.name + ' ' + pkg.version + '\n';
  for (const file of files) notices += '\n' + (await readFile(path.join(dir, file), 'utf8')).trim() + '\n';
}
for (const file of Object.values(result.metafile.outputs)) {
  for (const external of file.imports) {
    if (external.external && !external.path.startsWith('node:')) throw new Error('Unbundled dependency: ' + external.path);
  }
}
await writeFile(path.join(output, 'THIRD_PARTY_LICENSES.txt'), notices);
