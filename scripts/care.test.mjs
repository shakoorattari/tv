// Unit tests for dist/care.js (resume points, Watch later, screen time and the parent PIN).
// Runs in Node with a minimal localStorage, as in CI: node --test scripts/care.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function load() {
  const data = new Map(), session = new Map();
  const area = map => ({getItem: k => map.has(k) ? map.get(k) : null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k)});
  const context = {localStorage: area(data), sessionStorage: area(session), crypto: globalThis.crypto, TextEncoder, Date, JSON, Math, Number, String, Array, Object, Promise, Error};
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL('../dist/care.js', import.meta.url), 'utf8') + '\nthis.Care = Care;', context);
  return {Care: context.Care, data};
}

test('resume remembers mid-video points and forgets the start and the end', () => {
  const {Care} = load();
  Care.resume.save('a', 90, 300);
  assert.equal(Care.resume.get('a'), 90);
  Care.resume.save('a', 5, 300);
  assert.equal(Care.resume.get('a'), 0);
  Care.resume.save('b', 150, 300);
  Care.resume.save('b', 295, 300);
  assert.equal(Care.resume.get('b'), 0);
});

test('resume and Watch later are kept per profile', () => {
  const {Care, data} = load();
  data.set('strand.profiles.v1', JSON.stringify({active: 'one'}));
  Care.resume.save('a', 60, 300);
  assert.equal(Care.later.toggle('a'), true);
  data.set('strand.profiles.v1', JSON.stringify({active: 'two'}));
  assert.equal(Care.resume.get('a'), 0);
  assert.equal(Care.later.ids().length, 0);
  data.set('strand.profiles.v1', JSON.stringify({active: 'one'}));
  assert.equal(Care.resume.get('a'), 60);
  assert.equal(Care.later.has('a'), true);
  assert.equal(Care.later.toggle('a'), false);
});

test('screen-time limit counts playing time and accepts a parent grant', () => {
  const {Care} = load();
  assert.equal(Care.time.exceeded(), false);
  Care.time.setLimit('guest', 30);
  Care.time.add(1790);
  assert.equal(Care.time.exceeded(), false);
  Care.time.add(20);
  assert.equal(Care.time.exceeded(), true);
  Care.time.grant(15);
  assert.equal(Care.time.exceeded(), false);
  assert.ok(Care.time.remaining() > 800 && Care.time.remaining() <= 900);
});

test('parent PIN: set, verify, lock out after repeated misses', async () => {
  const {Care} = load();
  assert.equal(Care.pin.unlocked(), true);
  await Care.pin.set('2468');
  Care.pin.lock();
  assert.equal(Care.pin.unlocked(), false);
  assert.equal(await Care.pin.verify('0000'), false);
  assert.equal(await Care.pin.verify('2468'), true);
  for (let i = 0; i < 5; i++) await Care.pin.verify('1111');
  assert.ok(Care.pin.lockedFor() > 0);
  assert.equal(await Care.pin.verify('2468'), false, 'locked out even with the right PIN');
  await assert.rejects(Care.pin.set('12'), /4 to 8 digits/);
});

test('dead videos are remembered until cleared', () => {
  const {Care} = load();
  Care.dead.add('x');
  assert.equal(Care.dead.has('x'), true);
  Care.dead.clear();
  assert.equal(Care.dead.has('x'), false);
});
