// Creates server/.env from .env.example on first install, with a random JWT secret.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, '.env');
const examplePath = path.join(root, '.env.example');

if (!fs.existsSync(envPath)) {
  const secret = crypto.randomBytes(48).toString('hex');
  const content = fs
    .readFileSync(examplePath, 'utf8')
    .replace('JWT_SECRET="change-me"', `JWT_SECRET="${secret}"`);
  fs.writeFileSync(envPath, content);
  console.log('[setup] Created server/.env from .env.example');
}
