import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes, scryptSync } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createAuth, COOKIE_NAME, sessionCookie } from './auth.mjs';

const password = randomBytes(20).toString('hex');
const salt = randomBytes(16).toString('hex');
const auth = createAuth({ version: 1, ownerId: 'home-household', salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), sessionKey: randomBytes(32).toString('hex') });

test('password verification accepts only the configured password', async () => {
  assert.equal(await auth.checkPassword(password), true);
  assert.equal(await auth.checkPassword(password + 'x'), false);
  assert.equal(await auth.checkPassword(null), false);
  assert.equal(await auth.checkPassword('x'.repeat(513)), false);
});
test('sessions authenticate a valid signed cookie and reject tampering', () => {
  const token = auth.issueSession();
  assert.equal(auth.validSession(`other=ok; ${COOKIE_NAME}=${token}; later=ok`), true);
  const [payload, signature] = token.split('.');
  assert.equal(auth.validSession(`${COOKIE_NAME}=${payload}x.${signature}`), false);
  assert.equal(auth.validSession(`${COOKIE_NAME}=${payload}.${'a'.repeat(43)}`), false);
  assert.equal(auth.validSession(`${COOKIE_NAME}=${payload}.${'é'.repeat(43)}`), false);
  assert.equal(auth.validSession(`${COOKIE_NAME}=invalid`), false);
  assert.equal(auth.validSession(), false);
});
test('sessions expire after thirty days', () => {
  const token = auth.issueSession();
  const originalNow = Date.now;
  try {
    Date.now = () => originalNow() + 31 * 24 * 60 * 60 * 1000;
    assert.equal(auth.validSession(`${COOKIE_NAME}=${token}`), false);
  } finally { Date.now = originalNow; }
});
test('cookies are HttpOnly, same-site, scoped, and can be cleared', () => {
  assert.match(sessionCookie('token'), /Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000/);
  assert.match(sessionCookie('', { clear: true }), /Max-Age=0/);
});
test('cookies are marked Secure only when asked', () => {
  assert.doesNotMatch(sessionCookie('token'), /Secure/);
  assert.doesNotMatch(sessionCookie('', { clear: true }), /Secure/);
  assert.match(sessionCookie('token', { secure: true }), /Max-Age=2592000; Secure$/);
  assert.match(sessionCookie('', { clear: true, secure: true }), /Max-Age=0; Secure$/);
});
test('the server refuses to start with an unknown PUBLIC_SCHEME', () => {
  // The check runs before the auth file is read, so point that at nothing.
  const env = { ...process.env, PUBLIC_SCHEME: 'ftp', AUTH_FILE: 'missing-auth-file.json', DATA_DIR: 'missing-data-dir' };
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], { env, encoding: 'utf8', timeout: 30_000 });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /PUBLIC_SCHEME must be http or https, not "ftp"./);
});
