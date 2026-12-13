// Turns a built copy of the web app into the staging site: its own install identity, title and colour.
// Usage: node scripts/stage-site.mjs <site-dir>
import {readFileSync, writeFileSync, appendFileSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const dir = process.argv[2];
if (!dir) throw Error('Usage: node scripts/stage-site.mjs <site-dir>');

const manifestPath = join(dir, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
Object.assign(manifest, {
  name: 'Strand TV · Staging', short_name: 'Strand Staging', id: './staging', theme_color: '#f59e0b',
});
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

const indexPath = join(dir, 'index.html');
let html = readFileSync(indexPath, 'utf8');
const swaps = [
  [/<title>Strand TV/, '<title>[STAGING] Strand TV'],
  [/(<meta name="theme-color" content=")[^"]*/, '$1#f59e0b'],
  [/(<meta name="apple-mobile-web-app-title" content=")[^"]*/, '$1Strand Staging'],
  [/(<head>)/, '$1<meta name="robots" content="noindex,nofollow">'],
];
for (const [pattern, replacement] of swaps) {
  if (!pattern.test(html)) throw Error('Staging swap did not match: ' + pattern);
  html = html.replace(pattern, replacement);
}
writeFileSync(indexPath, html);

// Download buttons must offer the staging app, never the production APK.
for (const file of ['index.html', 'install.js', 'releases.js']) {
  const path = join(dir, file);
  const text = readFileSync(path, 'utf8');
  if (!text.includes('strand-tv.apk')) throw Error(file + ' no longer links to the APK; update stage-site.mjs');
  writeFileSync(path, text.replaceAll('strand-tv.apk', 'strand-tv-staging.apk'));
}

// Staging never reuses production Firebase, sign-in relay or API keys: it starts from a clean config.
const overlay = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'staging-overlay.js'), 'utf8');
writeFileSync(join(dir, 'config.js'), readFileSync(join(dir, 'config.js'), 'utf8') + '\n' + overlay);
