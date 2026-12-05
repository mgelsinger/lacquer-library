import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createAuth, sessionCookie } from './auth.mjs';
import { createRuntime } from './runtime.mjs';

const port = Number(process.env.PORT || 8788);
const allowedHosts = new Set((process.env.ALLOWED_HOSTS || `localhost:${port},127.0.0.1:${port}`).split(',').map(s => s.trim().toLowerCase()));
// The scheme browsers use to reach this server. Set https behind an HTTPS proxy; forwarded headers are not trusted.
const scheme = process.env.PUBLIC_SCHEME || 'http';
if (scheme !== 'http' && scheme !== 'https') throw new Error(`PUBLIC_SCHEME must be http or https, not "${scheme}".`);
const secure = scheme === 'https';
const auth = createAuth(JSON.parse(await readFile(process.env.AUTH_FILE || '.home/auth.json', 'utf8')));
const runtime = await createRuntime({ dataDir: process.env.DATA_DIR || '.home/data' });
const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;

function page(message = '', signedIn = false) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lacquer Library | Home</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f7f3ef;color:#382e3b;font:16px/1.6 system-ui,sans-serif;padding:24px}main{width:min(100%,440px);background:#fffdfb;border:1px solid #e4dbe4;border-radius:24px;padding:36px;box-shadow:0 18px 60px #4931490a}.eyebrow{color:#8d678b;font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase}h1{font:38px/1.15 Georgia,serif;margin:14px 0}p{color:#766b78}label{display:block;font-size:14px;font-weight:600;margin-top:26px}input,button,a.button{width:100%;border-radius:10px;font:inherit;padding:12px 14px}input{border:1px solid #cdbdce;background:white;margin:8px 0 16px}button,a.button{display:block;border:0;color:white;background:#765576;cursor:pointer;text-align:center;text-decoration:none}a{color:#765576}.message{color:#a4394e;font-size:14px}.note{font-size:12px;margin-top:24px}</style><main><div class="eyebrow">Your home collection</div><h1>Lacquer Library</h1><p>Your shades, your swatches, and a little help choosing what to wear.</p>${message ? `<p class="message" role="alert">${message}</p>` : ''}${signedIn ? '<a class="button" href="/">Open my collection</a><form method="post" action="/signout-with-chatgpt"><button style="margin-top:14px;background:#ede5ed;color:#765576">Sign out on this device</button></form>' : '<form method="post" action="/signin-with-chatgpt"><label for="password">Household password</label><input id="password" name="password" type="password" required maxlength="512" autocomplete="current-password" autofocus><button>Open my collection</button></form>'}<p class="note">Everyone who signs in here shares the same collection and personal polish photos.</p></main></html>`;
}
function send(res, status, body, type = 'text/plain; charset=utf-8', extra = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', ...extra });
  res.end(body);
}
const json = (res, status, error) => send(res, status, JSON.stringify({ error }), 'application/json');
const redirect = (res, destination, extra = {}) => send(res, 303, '', 'text/plain', { Location: destination, ...extra });
async function body(req, limit) {
  if (Number(req.headers['content-length']) > limit) throw Object.assign(new Error('Request too large.'), { status: 413 });
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Request too large.'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const server = createServer({ maxHeaderSize: 16 * 1024, requestTimeout: 60_000 }, async (req, res) => {
  try {
    const host = req.headers.host?.toLowerCase();
    if (!host || !allowedHosts.has(host)) return json(res, 403, 'Host not allowed.');
    if (!req.url?.startsWith('/') || req.url.startsWith('//')) return json(res, 400, 'Invalid request.');
    const url = new URL(req.url, `${scheme}://${host}`);
    if (url.origin !== `${scheme}://${host}`) return json(res, 400, 'Invalid request target.');
    if (url.pathname === '/healthz' && req.method === 'GET') return send(res, 200, 'ok');
    const mutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (mutating && (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin && req.headers.origin !== url.origin))) return json(res, 403, 'Request origin not allowed.');
    const signedIn = auth.validSession(req.headers.cookie);
    if (url.pathname === '/signin-with-chatgpt' || url.pathname === '/signout-with-chatgpt') {
      if (req.method === 'GET') return send(res, 200, page('', signedIn), 'text/html; charset=utf-8');
      if (req.method !== 'POST') return json(res, 405, 'Method not allowed.');
      if (url.pathname === '/signout-with-chatgpt') return redirect(res, '/signin-with-chatgpt', { 'Set-Cookie': sessionCookie('', { clear: true, secure }) });
      const key = req.socket.remoteAddress;
      const now = Date.now();
      for (const [address, value] of attempts) if (now - value.since > WINDOW_MS) attempts.delete(address);
      const attempt = attempts.get(key) || { count: 0, since: now };
      if (attempt.count >= 10) return send(res, 429, page('Too many attempts. Try again in 15 minutes.'), 'text/html; charset=utf-8', { 'Retry-After': '900' });
      if (!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded')) return json(res, 415, 'Use the password form.');
      attempt.count += 1;
      attempts.set(key, attempt);
      const password = new URLSearchParams((await body(req, 8192)).toString('utf8')).get('password');
      if (!(await auth.checkPassword(password))) return send(res, 401, page('That password did not match. Try again.'), 'text/html; charset=utf-8');
      attempts.delete(key);
      return redirect(res, '/', { 'Set-Cookie': sessionCookie(auth.issueSession(), { secure }) });
    }
    if (!signedIn) {
      if (url.pathname.startsWith('/api/')) return json(res, 401, 'Sign in with your household password.');
      return redirect(res, '/signin-with-chatgpt');
    }
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (/^(oai-|x-forwarded-|cf-|sec-websocket-)/i.test(key) || ['host', 'cookie', 'authorization', 'forwarded', 'connection', 'transfer-encoding', 'upgrade', 'content-length', 'accept-encoding'].includes(key)) continue;
      if (typeof value === 'string') headers.set(key, value);
    }
    // Only this authenticated boundary can provide the identity consumed by the Worker.
    headers.set('oai-authenticated-user-id', auth.ownerId);
    const requestBody = ['GET', 'HEAD'].includes(req.method) ? undefined : await body(req, 6 * 1024 * 1024);
    const response = await runtime.fetch(new Request(url, { method: req.method, headers, body: requestBody }));
    const responseHeaders = Object.fromEntries(response.headers);
    delete responseHeaders['transfer-encoding'];
    responseHeaders['x-content-type-options'] = 'nosniff';
    responseHeaders['x-frame-options'] = 'DENY';
    responseHeaders['referrer-policy'] = 'same-origin';
    res.writeHead(response.status, responseHeaders);
    if (response.body && req.method !== 'HEAD') await pipeline(Readable.fromWeb(response.body), res);
    else res.end();
  } catch (error) {
    if (!res.headersSent) json(res, error.status || 500, error.status ? error.message : 'The library is temporarily unavailable.');
    else res.destroy();
    if (!error.status) console.error('Home request failed:', error.message);
  }
});
server.listen(port, '0.0.0.0', () => console.log(`Lacquer Library home server listening on port ${port}`));
let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  const timeout = setTimeout(() => process.exit(1), 10_000).unref();
  server.close(async () => { await runtime.dispose(); clearTimeout(timeout); process.exit(0); });
  server.closeIdleConnections();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
