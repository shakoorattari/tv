// Publishes dist/kids-stats.js to Firestore (document stats/current) so every device sees fresh
// "Latest" and "Most watched" shelves without waiting for a release. Run by .github/workflows/stats.yml.
//   FIREBASE_SERVICE_ACCOUNT='<service account JSON>' node scripts/publish-stats.mjs [--dry]
import {readFileSync} from 'node:fs';
import {createSign} from 'node:crypto';
import vm from 'node:vm';

const stats = vm.runInNewContext(readFileSync(new URL('../dist/kids-stats.js', import.meta.url), 'utf8') + '\nkidsStats');
const ids = Object.keys(stats);
if (ids.length < 100) throw Error(`Refusing to publish: only ${ids.length} titles have stats.`);
const json = JSON.stringify(stats);
if (json.length > 900_000) throw Error('Stats exceed one Firestore document; shard them first.');
if (process.argv.includes('--dry')) { console.log(`Would publish ${ids.length} titles (${json.length} bytes).`); process.exit(0); }

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) { console.log('FIREBASE_SERVICE_ACCOUNT is not set; skipping publish.'); process.exit(0); }
const account = JSON.parse(raw);
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');

async function accessToken() {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64({alg: 'RS256', typ: 'JWT'}) + '.' + b64({
    iss: account.client_email, scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  });
  const signature = createSign('RSA-SHA256').update(unsigned).sign(account.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + signature}),
  });
  if (!res.ok) throw Error('Google sign-in for the service account failed: HTTP ' + res.status);
  return (await res.json()).access_token;
}

const url = `https://firestore.googleapis.com/v1/projects/${account.project_id}/databases/(default)/documents/stats/current`;
const res = await fetch(url, {
  method: 'PATCH',
  headers: {authorization: 'Bearer ' + await accessToken(), 'content-type': 'application/json'},
  body: JSON.stringify({fields: {
    json: {stringValue: json},
    count: {integerValue: String(ids.length)},
    updatedAt: {timestampValue: new Date().toISOString()},
  }}),
});
if (!res.ok) throw Error('Firestore write failed: HTTP ' + res.status + ' ' + (await res.text()).slice(0, 300));
console.log(`Published stats for ${ids.length} titles to Firestore.`);
