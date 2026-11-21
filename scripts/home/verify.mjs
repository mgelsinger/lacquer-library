// Run prepare, restart the container, then run finish to verify durable storage.
// Only this script's uniquely named test polish is created and removed.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { get } from 'node:http';

const root = fileURLToPath(new URL('../../', import.meta.url));
const mode = process.argv[2];
if (!['prepare', 'finish'].includes(mode)) throw new Error('Use verify.mjs prepare|finish');
const access = await readFile(`${root}/.home/access.txt`, 'utf8');
const base = process.env.HOME_TEST_URL || access.match(/Address: (.+)/)[1].trim();
const password = access.match(/Household password: (.+)/)[1].trim();
const statePath = `${root}/.home/verification.json`;
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9WQAAAAASUVORK5CYII=', 'base64');
const login = async () => {
  const response = await fetch(`${base}/signin-with-chatgpt`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: base }, body: new URLSearchParams({ password }) });
  assert.equal(response.status, 303, 'household sign-in');
  return response.headers.get('set-cookie').split(';')[0];
};
const cookie = await login();
const request = (path, options = {}) => fetch(`${base}${path}`, { ...options, redirect: 'manual', headers: { Cookie: cookie, Origin: base, ...options.headers } });
const change = async action => {
  const response = await request('/api/inventory', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action) });
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
};
assert.equal((await fetch(`${base}/healthz`)).status, 200);
if (mode === 'prepare') {
  try { await readFile(statePath); throw new Error('An unfinished verification exists. Run finish first.'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  assert.equal((await fetch(`${base}/api/inventory`, { headers: { 'oai-authenticated-user-id': 'home-household' } })).status, 401, 'spoofed identity rejected');
  assert.equal((await request('/api/inventory', { headers: { Cookie: 'lacquer_home_session=invalid' } })).status, 401);
  assert.equal((await request('/api/inventory', { method: 'POST', headers: { Origin: 'http://other.example' }, body: '{}' })).status, 403);
  const untrustedHostStatus = await new Promise((resolve, reject) => {
    get(`${base}/api/inventory`, { headers: { Host: 'untrusted.example' } }, response => { response.resume(); resolve(response.statusCode); }).on('error', reject);
  });
  assert.equal(untrustedHostStatus, 403);
  assert.equal((await request('/')).status, 200);
  const catalogResponse = await request('/catalog.json');
  assert.equal(catalogResponse.status, 200);
  const polish = { id: `manual:docker-check-${randomUUID()}`, name: 'Docker persistence check', brand: "Bee's Knees Lacquer", brandId: 'bkl', description: 'Temporary verification record', tags: [], custom: true };
  const added = await change({ action: 'add', polish, notes: 'Saved across container restart.' });
  assert.ok(added.entries.some(entry => entry.polish.id === polish.id));
  await writeFile(statePath, JSON.stringify({ id: polish.id }), { mode: 0o600 });
  const response = await request(`/api/photos?polishId=${encodeURIComponent(polish.id)}`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: pixel });
  assert.equal(response.status, 200, await response.clone().text());
  const photo = await response.json();
  await writeFile(statePath, JSON.stringify({ id: polish.id, photoUrl: photo.photoUrl }), { mode: 0o600 });
  const secondCookie = await login();
  const shared = await (await request('/api/inventory', { headers: { Cookie: secondCookie, 'oai-authenticated-user-id': 'spoofed-owner' } })).json();
  assert.ok(shared.entries.some(entry => entry.polish.id === polish.id), 'separate devices share one trusted household identity');
  console.log('PASS: sign-in, unauthorized access, forged identity, origin/Host validation, page, catalog, inventory, photo upload, shared collection. Restart the container, then run finish.');
} else {
  const state = JSON.parse(await readFile(statePath, 'utf8'));
  const inventory = await (await request('/api/inventory')).json();
  const entry = inventory.entries.find(item => item.polish.id === state.id);
  assert.equal(entry?.notes, 'Saved across container restart.', 'inventory survived restart');
  if (state.photoUrl) {
    assert.equal(entry.photoUrl, state.photoUrl);
    const response = await request(state.photoUrl);
    assert.equal(response.status, 200);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), pixel, 'photo survived restart');
  }
  await change({ action: 'remove', id: state.id });
  if (state.photoUrl) assert.equal((await request(state.photoUrl)).status, 404, 'removed photo is unavailable');
  await unlink(statePath);
  console.log('PASS: inventory and personal photo survived restart; temporary test data removed.');
}
