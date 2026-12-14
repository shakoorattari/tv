// Signs in as the Firebase service account (FIREBASE_SERVICE_ACCOUNT, JSON) and returns an OAuth access token.
import {createSign} from 'node:crypto';

export function serviceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  return raw ? JSON.parse(raw) : null;
}

export async function accessToken(account, scope) {
  const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64({alg: 'RS256', typ: 'JWT'}) + '.' + b64({
    iss: account.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  });
  const signature = createSign('RSA-SHA256').update(unsigned).sign(account.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + signature}),
  });
  if (!res.ok) throw Error('Google sign-in for the service account failed: HTTP ' + res.status);
  return (await res.json()).access_token;
}
