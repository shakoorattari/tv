// Unit tests for the scheduled live check (scripts/check-live.mjs): node --test scripts/live.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decode, pickLive, feedIds} from './check-live.mjs';

test('decodes the Firestore document that holds live channels', () => {
  const doc = {mapValue: {fields: {items: {arrayValue: {values: [
    {mapValue: {fields: {id: {stringValue: 'UCaaaaaaaaaaaaaaaaaaaaaa'}, title: {stringValue: 'Madani'}, videoId: {stringValue: ''}}}},
  ]}}}}};
  assert.deepEqual(decode(doc), {items: [{id: 'UCaaaaaaaaaaaaaaaaaaaaaa', title: 'Madani', videoId: ''}]});
  assert.deepEqual(decode({mapValue: {}}), {});
});

test('picks the first live video, pinned video first', () => {
  const videos = [
    {id: 'recent00001', snippet: {liveBroadcastContent: 'none', title: 'Old'}},
    {id: 'pinned00001', snippet: {liveBroadcastContent: 'live', title: 'Pinned stream'}},
    {id: 'recent00002', snippet: {liveBroadcastContent: 'live', title: 'Other stream'}},
  ];
  assert.deepEqual(pickLive(['pinned00001', 'recent00001', 'recent00002'], videos), {videoId: 'pinned00001', title: 'Pinned stream'});
  assert.equal(pickLive(['recent00001'], videos), null);
  assert.equal(pickLive([], videos), null);
});

test('reads video ids from a channel uploads feed', () => {
  const xml = '<feed><entry><yt:videoId>abcdefghijk</yt:videoId></entry><entry><yt:videoId>ABCDEFGHIJK</yt:videoId></entry></feed>';
  assert.deepEqual(feedIds(xml), ['abcdefghijk', 'ABCDEFGHIJK']);
});
