// Unit tests for the scheduled live check (scripts/check-live.mjs): node --test scripts/live.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decode, pickLive, feedIds, findCandidates} from './check-live.mjs';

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

const streaming = {id: 'UC' + 'a'.repeat(22)};
const answer = (body, ok = true) => ({ok, status: ok ? 200 : 500, json: async () => body, text: async () => body});
const entry = id => '<yt:videoId>' + id + '</yt:videoId>';
const youtube = ({api, uploads, channel}) => async url => {
  if (url.includes('playlistItems')) return api === null ? answer('', false) : answer({items: api.map(videoId => ({contentDetails: {videoId}}))});
  const found = url.includes('playlist_id') ? uploads : channel;
  return found === null ? answer('', false) : answer(found.map(entry).join(''));
};

test('an empty channel feed does not hide the stream listed in the uploads playlist', async () => {
  const request = youtube({api: ['streamVideo'], uploads: ['streamVideo'], channel: []});
  assert.deepEqual(await findCandidates(streaming, {key: 'k', request}), ['streamVideo']);
});

test('the uploads feed covers for a failing API, with the pinned video first', async () => {
  const request = youtube({api: null, uploads: ['streamVideo'], channel: []});
  assert.deepEqual(await findCandidates({...streaming, videoId: 'pinnedVideo'}, {key: 'k', request}), ['pinnedVideo', 'streamVideo']);
});

test('nothing found while a source failed is an error, not "not live"', async () => {
  await assert.rejects(findCandidates(streaming, {key: 'k', request: youtube({api: null, uploads: null, channel: []})}), /HTTP 500/);
});
