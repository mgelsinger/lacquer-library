import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
export const COOKIE_NAME = 'lacquer_home_session';
export const SESSION_SECONDS = 30 * 24 * 60 * 60;

export function createAuth(config) {
  if (config.version !== 1 || !/^[a-f0-9]{32}$/.test(config.salt) ||
      !/^[a-f0-9]{128}$/.test(config.passwordHash) || !/^[a-f0-9]{64}$/.test(config.sessionKey) ||
      config.ownerId !== 'home-household') throw new Error('Invalid household authentication file.');
  const sign = payload => createHmac('sha256', Buffer.from(config.sessionKey, 'hex')).update(payload).digest('base64url');
  return {
    ownerId: config.ownerId,
    async checkPassword(password) {
      if (typeof password !== 'string' || password.length > 512) return false;
      const hash = await derive(password, config.salt, 64);
      return timingSafeEqual(hash, Buffer.from(config.passwordHash, 'hex'));
    },
    issueSession() {
      const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS, nonce: randomBytes(16).toString('hex') })).toString('base64url');
      return `${payload}.${sign(payload)}`;
    },
    validSession(cookieHeader = '') {
      const token = cookieHeader.split(';').map(v => v.trim()).find(v => v.startsWith(`${COOKIE_NAME}=`))?.slice(COOKIE_NAME.length + 1);
      if (!token || token.length > 512) return false;
      const parts = token.split('.');
      if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[1])) return false;
      const signature = sign(parts[0]);
      if (parts[1].length !== signature.length || !timingSafeEqual(Buffer.from(parts[1]), Buffer.from(signature))) return false;
      try {
        const value = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
        return Number.isSafeInteger(value.exp) && value.exp > Date.now() / 1000 && value.exp <= Date.now() / 1000 + SESSION_SECONDS;
      } catch { return false; }
    },
  };
}

export function sessionCookie(token, { clear = false, secure = false } = {}) {
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : SESSION_SECONDS}${secure ? '; Secure' : ''}`;
}
