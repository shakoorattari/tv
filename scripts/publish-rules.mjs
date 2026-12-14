// Publishes firestore.rules to the Firebase project, so a merged rules change takes effect without the console.
// Run by .github/workflows/rules.yml. The service account needs the "Firebase Rules Admin" role.
//   FIREBASE_SERVICE_ACCOUNT='<json>' node scripts/publish-rules.mjs
import {readFileSync} from 'node:fs';
import {accessToken, serviceAccount} from './google-auth.mjs';

const account = serviceAccount();
if (!account) { console.log('FIREBASE_SERVICE_ACCOUNT is not set; publish firestore.rules in the Firebase console.'); process.exit(0); }
const project = account.project_id;
const token = await accessToken(account, 'https://www.googleapis.com/auth/firebase');
const headers = {authorization: 'Bearer ' + token, 'content-type': 'application/json'};
const api = 'https://firebaserules.googleapis.com/v1/projects/' + project;

const created = await fetch(api + '/rulesets', {method: 'POST', headers,
  body: JSON.stringify({source: {files: [{name: 'firestore.rules', content: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')}]}})});
if (!created.ok) throw Error('Firebase rejected the rules: HTTP ' + created.status + ' ' + (await created.text()).slice(0, 500));
const {name: rulesetName} = await created.json();
const release = `projects/${project}/releases/cloud.firestore`;
const updated = await fetch('https://firebaserules.googleapis.com/v1/' + release, {method: 'PATCH', headers,
  body: JSON.stringify({release: {name: release, rulesetName}})});
if (!updated.ok) throw Error('Releasing the rules failed: HTTP ' + updated.status + ' ' + (await updated.text()).slice(0, 500));
console.log('Published firestore.rules as ' + rulesetName);
