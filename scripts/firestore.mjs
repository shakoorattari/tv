// Minimal Firestore REST helpers for the scheduled jobs (service account; rules do not apply to it).
import {accessToken} from './google-auth.mjs';

// Turns a Firestore REST value into plain JSON.
export function decode(value) {
  if (!value || typeof value !== 'object') return null;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('nullValue' in value) return null;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decode);
  if ('mapValue' in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([k, v]) => [k, decode(v)]));
  return null;
}

// Plain JSON into a Firestore REST value.
export function encode(value) {
  if (value === null || value === undefined) return {nullValue: null};
  if (typeof value === 'string') return {stringValue: value};
  if (typeof value === 'boolean') return {booleanValue: value};
  if (typeof value === 'number') return Number.isInteger(value) ? {integerValue: String(value)} : {doubleValue: value};
  if (Array.isArray(value)) return {arrayValue: {values: value.map(encode)}};
  return {mapValue: {fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]))}};
}

export async function firestore(account) {
  const token = await accessToken(account, 'https://www.googleapis.com/auth/datastore');
  const base = `https://firestore.googleapis.com/v1/projects/${account.project_id}/databases/(default)/documents/`;
  const auth = {authorization: 'Bearer ' + token};
  return {
    async get(path) {
      const res = await fetch(base + path, {headers: auth});
      if (res.status === 404) return null;
      if (!res.ok) throw Error(`Reading ${path} failed: HTTP ${res.status}`);
      return decode({mapValue: {fields: (await res.json()).fields || {}}});
    },
    async set(path, data) {
      const res = await fetch(base + path, {method: 'PATCH', headers: {...auth, 'content-type': 'application/json'},
        body: JSON.stringify({fields: encode(data).mapValue.fields})});
      if (!res.ok) throw Error(`Writing ${path} failed: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    },
  };
}
