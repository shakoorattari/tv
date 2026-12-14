import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const file = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const emails = (text, pattern) => text.match(pattern)[1].match(/[\w.+-]+@[\w.-]+/g).sort();

test('the app and the Firestore rules allow the same panel admins', () => {
  const app = emails(file('dist/firebase.js'), /const panelAdmins = \[([^\]]*)\]/);
  const rules = emails(file('firestore.rules'), /token\.email\.lower\(\) in \[([^\]]*)\]/);
  assert.deepEqual(app, rules);
  assert.deepEqual(app, ['ai.binmushtaq@gmail.com', 'ali.eliteprofast@gmail.com', 'binmushtaq@gmail.com']);
});
