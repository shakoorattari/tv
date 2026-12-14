// Unit tests for the hourly channel sync (scripts/sync-channels.mjs): node --test scripts/channels.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseFeed, accept, entry, merge, defaultChannels, FEED_MAX} from './sync-channels.mjs';

const channel = {id: 'UCaaaaaaaaaaaaaaaaaaaaaa', title: 'Kids Channel', category: 'Cartoons', language: 'Urdu', include: '', exclude: 'trailer, promo'};

test('reads entries from a channel feed and keeps titles exactly', () => {
  const xml = '<feed><entry><yt:videoId>abcdefghijk</yt:videoId><title>ALLAH Ho &amp; Lori | Part 1</title><published>2026-12-14T10:00:00+00:00</published></entry></feed>';
  assert.deepEqual(parseFeed(xml), [{id: 'abcdefghijk', title: 'ALLAH Ho & Lori | Part 1', published: '2026-12-14T10:00:00+00:00'}]);
});

test('admin keywords filter titles; the built-in kid-safety filter always applies', () => {
  assert.equal(accept(channel, {title: 'Episode 5'}), true);
  assert.equal(accept(channel, {title: 'New season trailer'}), false);
  assert.equal(accept({...channel, include: 'episode'}, {title: 'Song'}), false);
  assert.equal(accept({...channel, exclude: ''}, {title: 'Watch us live now'}), false, 'live streams are never imported');
  assert.equal(accept({...channel, exclude: ''}, {title: 'Funny #shorts'}), false);
});

test('builds a catalogue entry with the channel category and language', () => {
  const v = entry(channel, {id: 'abcdefghijk', title: 'Episode 5', published: '2026-12-14T10:00:00+00:00'});
  assert.equal(v.title, 'Episode 5');
  assert.equal(v.description, 'Urdu · Kids Channel');
  assert.equal(v.category, 'Cartoons');
  assert.equal(v.published, '2026-12-14');
  assert.equal(entry({...channel, language: 'auto'}, {id: 'x', title: 'نشيد', published: ''}).description.split(' · ')[0], 'Arabic');
});

test('merges newest first, follows category changes and caps the size', () => {
  const old = [{id: 'old', published: '2026-01-01', channelId: channel.id, category: 'Old name'}];
  const added = [{id: 'new', published: '2026-12-14', channelId: channel.id, category: 'Cartoons'}];
  const out = merge(old, [...added, ...old], [channel]);
  assert.deepEqual(out.map(v => v.id), ['new', 'old']);
  assert.equal(out[1].category, 'Cartoons');
  assert.equal(merge([], Array.from({length: FEED_MAX + 5}, (_, i) => ({id: 'v' + i, published: ''})), []).length, FEED_MAX);
});

test('default channels come from catalog-sources.json', () => {
  const list = defaultChannels();
  assert.ok(list.length >= 5);
  assert.ok(list.every(c => /^UC[\w-]{22}$/.test(c.id) && c.category && c.enabled));
});
