#!/usr/bin/env node
// End-to-end check of sign-up and sign-in through the running stack (DESIGN.md §5, ADR-0004,
// ADR-0026). Plays the iOS app: a P-256 device key signs every request. Reads the email code
// from Mailpit. Synthetic data only; talks to 127.0.0.1 only. Exits non-zero on any failure.
//
//   node infra/scripts/auth-flow.mjs
import { createHash, createHmac, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';

const GATEWAY = 'http://127.0.0.1:8080';
const MAILPIT = 'http://127.0.0.1:8025';

let passed = 0;
let failed = 0;
const ok = (label) => {
  passed += 1;
  console.log(`  ok    ${label}`);
};
const bad = (label) => {
  failed += 1;
  console.log(`  FAIL  ${label}`);
};
const expect = (condition, label) => (condition ? ok(label) : bad(label));

function newDevice() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return { privateKey, publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64url') };
}

/** Signs exactly as the app does: FT-SIG-V1, method, path, timestamp, nonce, body hash. */
async function call(device, method, path, body, { token, nonce, sendKey = !token, timestamp } = {}) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const ts = timestamp ?? String(Math.floor(Date.now() / 1000));
  const n = nonce ?? randomBytes(16).toString('base64url');
  const bodyHash = createHash('sha256').update(raw).digest('base64url');
  const input = ['FT-SIG-V1', method, path, ts, n, bodyHash].join('\n');
  const signature = sign('sha256', Buffer.from(input), { key: device.privateKey, dsaEncoding: 'der' }).toString('base64url');
  const headers = { 'x-ft-timestamp': ts, 'x-ft-nonce': n, 'x-ft-signature': signature };
  if (raw) headers['content-type'] = 'application/json';
  if (sendKey) headers['x-ft-device-key'] = device.publicKey;
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${GATEWAY}${path}`, { method, headers, body: raw || undefined });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, nonce: n };
}

function totp(secret, offsetSteps = 0) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of secret) bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offsetSteps));
  const mac = createHmac('sha1', key).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1e6).padStart(6, '0');
}

async function mailFor(address, subject) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`)).json();
    const found = list.messages?.find((m) => m.Subject === subject);
    if (found) return (await (await fetch(`${MAILPIT}/api/v1/message/${found.ID}`)).json()).Text;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return null;
}

const email = `test-${randomUUID()}@example.com`;
const password = `orange tractor ${randomUUID()}`;
const device = newDevice();
const profile = { email, preferredName: 'Amina', country: 'KE', locale: 'en-KE', displayCurrency: 'KES' };

console.log('Sign-up (§5.1)');
const start = await call(device, 'POST', '/v1/signup/start', profile);
expect(start.status === 201 && /^[A-Za-z0-9_-]{43}$/.test(start.body?.signupId ?? ''), 'start returns a sign-up id');
const signupId = start.body?.signupId;
const codeMail = await mailFor(email, 'Your FinaTrack code');
const code = codeMail?.match(/code to finish signing up is (\d{6})/)?.[1];
expect(Boolean(code), 'the 6-digit code arrives by email (through the encrypted queue)');

const stranger = newDevice();
let r = await call(stranger, 'POST', '/v1/signup/verify-email', { signupId, code });
expect(r.status === 400, 'another device cannot continue this sign-up');
r = await call(device, 'POST', '/v1/signup/verify-email', { signupId, code: code === '000000' ? '111111' : '000000' });
expect(r.status === 400 && r.body?.error?.code === 'validation_failed', 'a wrong code is refused');
r = await call(device, 'POST', '/v1/signup/verify-email', { signupId, code });
expect(r.status === 204, 'the right code verifies the email');

r = await call(device, 'POST', '/v1/signup/password', { signupId, password: 'password1234' });
expect(r.status === 400 && r.body?.error?.code === 'password_not_allowed', 'a breached password is refused');
r = await call(device, 'POST', '/v1/signup/password', { signupId, password: 'short' });
expect(r.status === 400 && r.body?.error?.code === 'password_not_allowed', 'a short password is refused');
r = await call(device, 'POST', '/v1/signup/password', { signupId, password });
expect(r.status === 204, 'a strong password is accepted');

r = await call(device, 'POST', '/v1/signup/totp', { signupId });
const secret = r.body?.secret;
expect(r.status === 201 && /^[A-Z2-7]{32}$/.test(secret ?? '') && r.body?.uri?.startsWith('otpauth://totp/'), 'authenticator secret and QR URI');
r = await call(device, 'POST', '/v1/signup/complete', { signupId, totpCode: totp(secret), deviceName: 'Test iPhone' });
expect(r.status === 201 && r.body?.recoveryCodes?.length === 10, 'sign-up completes with 10 recovery codes');
let token = r.body?.sessionToken;

console.log('Sessions (ADR-0004)');
r = await call(device, 'GET', '/v1/me', undefined, { token });
expect(r.status === 200 && r.body?.preferredName === 'Amina' && r.body?.displayCurrency === 'KES', 'a signed request with the session reads the profile');
const replay = await call(device, 'GET', '/v1/me', undefined, { token, nonce: r.nonce });
expect(replay.status === 401, 'a replayed nonce is refused');
r = await call(device, 'GET', '/v1/me', undefined, { token, timestamp: String(Math.floor(Date.now() / 1000) - 300) });
expect(r.status === 401, 'an old timestamp is refused');
r = await call(stranger, 'GET', '/v1/me', undefined, { token });
expect(r.status === 401, 'a stolen token is useless without the device key');
// The local stack only (127.0.0.1); TLS at the edge is not part of the development stack.
// nosemgrep: typescript.react.security.react-insecure-request.react-insecure-request
r = await fetch(`${GATEWAY}/v1/me`, { headers: { authorization: `Bearer ${token}` } });
expect(r.status === 401, 'an unsigned request is refused');
r = await call(device, 'POST', '/v1/sign-out', undefined, { token });
expect(r.status === 204, 'sign-out');
r = await call(device, 'GET', '/v1/me', undefined, { token });
expect(r.status === 401, 'the session no longer works after sign-out');

console.log('Sign-in (§5.7)');
const wait = Math.max(0, 30000 - (Date.now() % 30000)) + 500; // next TOTP step: codes are single-use
await new Promise((resolve) => setTimeout(resolve, wait));
r = await call(device, 'POST', '/v1/sign-in', { email, password: `${password}x`, totpCode: totp(secret), deviceName: 'Test iPhone' });
const wrongPassword = r.body?.error;
expect(r.status === 401, 'a wrong password is refused');
r = await call(device, 'POST', '/v1/sign-in', { email: `nobody-${randomUUID()}@example.com`, password, totpCode: totp(secret), deviceName: 'Test iPhone' });
expect(r.status === 401 && r.body?.error?.code === wrongPassword?.code && r.body?.error?.message === wrongPassword?.message, 'an unknown email gets the identical error');
r = await call(device, 'POST', '/v1/sign-in', { email, password, totpCode: totp(secret), deviceName: 'Test iPhone' });
expect(r.status === 201 && /^[A-Za-z0-9_-]{43}$/.test(r.body?.sessionToken ?? ''), 'sign-in with password and authenticator code');
token = r.body?.sessionToken;
r = await call(device, 'GET', '/v1/me', undefined, { token });
expect(r.status === 200, 'the new session works');

const again = await call(newDevice(), 'POST', '/v1/signup/start', profile);
expect(again.status === 201 && Boolean(again.body?.signupId), 'signing up again with the same email looks the same');
expect(Boolean(await mailFor(email, 'Someone tried to sign up with your email')), "the owner is told instead of getting a code");

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
