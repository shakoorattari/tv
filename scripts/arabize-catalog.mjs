// Rewrites romanised Quranic words and phrases in dist/kids-catalog.js into Arabic script (rules: dist/arabic.js).
// Dry run by default; --write saves. Safe to repeat.
import {readFileSync, writeFileSync} from 'node:fs';
import vm from 'node:vm';
import {ArabicText} from './arabic.mjs';

const path = new URL('../dist/kids-catalog.js', import.meta.url);
const source = readFileSync(path, 'utf8');
const header = source.match(/^(?:\/\/[^\n]*\n)+/)[0];
const catalog = vm.runInNewContext(source + '\nkidsCatalog');
let changed = 0;
for (const v of catalog) {
  for (const field of ['title', 'description']) {
    const fixed = ArabicText.fix(v[field]);
    if (fixed !== v[field]) { changed++; console.log(`${v.id} ${field}: ${v[field]}  →  ${fixed}`); v[field] = fixed; }
  }
}
if (process.argv.includes('--write') && changed) writeFileSync(path, header + 'const kidsCatalog = ' + JSON.stringify(catalog, null, 2) + ';\n');
console.log(`${changed} field(s) ${process.argv.includes('--write') ? 'rewritten' : 'would change (add --write)'}.`);
