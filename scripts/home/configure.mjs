import { randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const ip = args[args.indexOf('--bind-ip') + 1];
if (!args.includes('--bind-ip') || isIP(ip) !== 4) {
  throw new Error('Run: node scripts/home/configure.mjs --bind-ip YOUR_HOME_LAN_IPV4');
}
const homeDir = join(root, '.home');
const authFile = join(homeDir, 'auth.json');
const envFile = join(root, '.env');
mkdirSync(homeDir, { recursive: true, mode: 0o700 });
if (!existsSync(authFile)) {
  const password = randomBytes(18).toString('base64url');
  const salt = randomBytes(16).toString('hex');
  const config = {
    version: 1,
    ownerId: 'home-household',
    salt,
    passwordHash: scryptSync(password, salt, 64).toString('hex'),
    sessionKey: randomBytes(32).toString('hex'),
  };
  writeFileSync(authFile, JSON.stringify(config, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  writeFileSync(join(homeDir, 'access.txt'), `Lacquer Library home access\n\nAddress: http://${ip}:8788\nHousehold password: ${password}\n\nAll devices use the same collection. Keep this file private.\n`, { mode: 0o600, flag: 'wx' });
  console.log('Created household credentials. Open .home/access.txt to see the password.');
} else {
  console.log('Kept existing household credentials.');
}
if (!existsSync(envFile)) {
  writeFileSync(envFile, `LACQUER_BIND_IP=${ip}\nLACQUER_PORT=8788\nLACQUER_ALLOWED_HOSTS=${ip}:8788,localhost:8788,127.0.0.1:8788\n`, { mode: 0o600, flag: 'wx' });
  console.log('Created .env with the home-network address.');
} else {
  console.log('Kept existing .env. Check its bind address before starting Docker.');
}
