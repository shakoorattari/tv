// Runs every check CI runs on the web side, plus consistency checks CI would only catch in production.
// Run before every push and before opening a pull request:  node scripts/preflight.mjs [base-ref]
// (base-ref defaults to origin/main; it decides which platforms need a changelog entry.)
import {execFileSync} from 'node:child_process';
import {readdirSync, readFileSync, existsSync} from 'node:fs';

const base = process.argv[2] || 'origin/main';
const failures = [];
const run = (label, cmd, args) => {
  process.stdout.write(`• ${label} … `);
  try { execFileSync(cmd, args, {stdio: 'pipe'}); console.log('ok'); }
  catch (error) { console.log('FAILED'); failures.push(label); console.log(String(error.stdout || '') + String(error.stderr || '')); }
};
const files = (dir, pattern) => readdirSync(dir).filter(f => pattern.test(f)).map(f => dir + '/' + f);

// 1. Syntax of every script that ships or runs in CI.
for (const file of [...files('dist', /\.js$/), ...files('worker', /\.mjs$/), ...files('scripts', /\.(mjs|js)$/)]) {
  try { execFileSync('node', ['--check', file], {stdio: 'pipe'}); }
  catch (error) { failures.push('syntax: ' + file); console.log(String(error.stderr)); }
}
console.log('• syntax of dist, worker and scripts … ' + (failures.some(f => f.startsWith('syntax')) ? 'FAILED' : 'ok'));

// 2. Unit tests, all of them, so a new test file is never forgotten.
run('unit tests (scripts/*.test.mjs)', 'node', ['--test', ...files('scripts', /\.test\.mjs$/)]);

// 3. Catalogue rules.
run('catalogue check', 'node', ['scripts/check-catalog.mjs']);

// 4. Changelog: valid, and a new entry for each platform whose code changed since the base.
let hasBase = true;
try { execFileSync('git', ['rev-parse', '--verify', '--quiet', base], {stdio: 'pipe'}); } catch { hasBase = false; }
run('changelog and version bumps' + (hasBase ? ` (against ${base})` : ' (no base ref, format only)'), 'node', ['scripts/check-changelog.mjs', ...(hasBase ? [base] : [])]);

// 5. Every script and stylesheet the page loads exists, and the service worker caches it for offline starts.
process.stdout.write('• index.html, files and service worker agree … ');
const html = readFileSync('dist/index.html', 'utf8'), sw = readFileSync('dist/sw.js', 'utf8');
const loaded = [...html.matchAll(/(?:src|href)="\.\/([\w./-]+\.(?:js|css))"/g)].map(m => m[1]);
const problems = [];
const cached = (sw.match(/const assets = \[([\s\S]*?)\];/)?.[1] || '').match(/'[^']+'/g)?.map(s => s.slice(1, -1)) || [];
const versioned = sw.match(/versioned = [^\n]*\/\^\(\?:([^)]*)\)\$\//)?.[1].split('|').map(s => s.replace(/\\\./g, '.')) || [];
for (const file of loaded) {
  if (!existsSync('dist/' + file)) problems.push(`${file} is loaded by index.html but does not exist`);
  if (!cached.includes(file)) problems.push(`${file} is missing from the assets list in sw.js`);
  if (!versioned.includes(file)) problems.push(`${file} is missing from the versioned file pattern in sw.js`);
}
for (const file of cached) if (!existsSync('dist/' + file)) problems.push(`sw.js caches ${file}, which does not exist`);
console.log(problems.length ? 'FAILED\n  ' + problems.join('\n  ') : 'ok');
if (problems.length) failures.push('index.html and sw.js');

console.log(failures.length ? `\n${failures.length} check(s) failed: ${failures.join(', ')}` :
  '\nAll web checks passed. Android builds and lint run in CI (no Android SDK needed locally). For UI changes, also run the browser smoke test in AGENTS.md.');
process.exit(failures.length ? 1 : 0);
