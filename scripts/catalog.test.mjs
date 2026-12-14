// Unit tests for dist/catalog.js, the layered shared catalogue: node --test scripts/catalog.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const context = {};
vm.createContext(context);
vm.runInContext(readFileSync(new URL('../dist/catalog.js', import.meta.url), 'utf8') + '\nthis.Catalog = Catalog;', context);
const {Catalog} = context;
const plain = value => JSON.parse(JSON.stringify(value));
const yt = id => 'https://www.youtube.com/watch?v=' + id;
const bundle = {categories: ['Cartoons', 'Nasheeds'], videos: [
  {id: 'aaaaaaaaaaa', title: 'ALLAH Ho ALLAH Ho Lori', category: 'Nasheeds', url: yt('aaaaaaaaaaa'), art: 'youtube'},
  {id: 'bbbbbbbbbbb', title: 'Episode 1', category: 'Cartoons', url: yt('bbbbbbbbbbb'), art: 'youtube'},
]};
const feed = [
  {id: 'ccccccccccc', title: 'New upload', category: 'Cartoons', url: yt('ccccccccccc'), art: 'youtube', published: '2026-12-14'},
  {id: 'aaaaaaaaaaa', title: 'Duplicate of bundled', category: 'Cartoons', url: yt('aaaaaaaaaaa')},
];

test('with no admin changes, everyone sees the bundle plus channel uploads, newest uploads first', () => {
  const built = plain(Catalog.build(bundle, null, feed));
  assert.deepEqual(built.videos.map(v => v.id), ['ccccccccccc', 'aaaaaaaaaaa', 'bbbbbbbbbbb']);
  assert.deepEqual(built.categories, ['Cartoons', 'Nasheeds']);
  assert.equal(built.videos.find(v => v.id === 'aaaaaaaaaaa').title, 'ALLAH Ho ALLAH Ho Lori', 'titles are kept as stored');
});

test('admin edits, additions and hiding layer on top without touching the bundle', () => {
  const overrides = {
    videos: {bbbbbbbbbbb: {title: 'Episode One'}, ddddddddddd: {title: 'Added by admin', category: 'Nasheeds', url: yt('ddddddddddd')}},
    hidden: ['ccccccccccc'],
  };
  const built = plain(Catalog.build(bundle, overrides, feed));
  assert.deepEqual(built.videos.map(v => v.id), ['ddddddddddd', 'aaaaaaaaaaa', 'bbbbbbbbbbb']);
  assert.equal(built.videos.find(v => v.id === 'bbbbbbbbbbb').title, 'Episode One');
  const admin = plain(Catalog.build(bundle, overrides, feed, {admin: true}));
  assert.equal(admin.videos.find(v => v.id === 'ccccccccccc').hidden, true, 'admins still see hidden videos');
});

test('categories can be renamed, reordered and hidden, and renames follow later uploads', () => {
  const o = Catalog.normalize({});
  Catalog.renameCategory(o, 'Cartoons', 'Stories');
  Catalog.moveCategory(o, ['Stories', 'Nasheeds'], 'Nasheeds', -1);
  let built = plain(Catalog.build(bundle, o, feed));
  assert.deepEqual(built.categories, ['Nasheeds', 'Stories']);
  assert.ok(built.videos.filter(v => v.id !== 'aaaaaaaaaaa').every(v => v.category === 'Stories'), 'channel uploads use the new name too');
  Catalog.renameCategory(o, 'Stories', 'Tales');
  assert.deepEqual(plain(o.categories.renamed), {Cartoons: 'Tales'}, 'a second rename updates the first');
  o.categories.hidden = Catalog.toggle(o.categories.hidden, 'Tales', true);
  built = plain(Catalog.build(bundle, o, feed));
  assert.deepEqual(built.categories, ['Nasheeds']);
  assert.deepEqual(built.videos.map(v => v.id), ['aaaaaaaaaaa']);
});

test('ignores malformed data from the database', () => {
  const built = plain(Catalog.build(bundle, {videos: 'x', hidden: [1, null], categories: {order: 'y', renamed: {A: 5}}}, 'not a list'));
  assert.equal(built.videos.length, 2);
});
