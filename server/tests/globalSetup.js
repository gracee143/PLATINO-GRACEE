// Prepares an isolated PostgreSQL test schema (sirms_test, or TEST_DATABASE_URL) by applying
// the real Prisma migrations. The working `public` schema is never touched.
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(serverRoot, '.env') });

function resolveTestDatabaseUrl() {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  if (!process.env.DATABASE_URL) {
    throw new Error('Set TEST_DATABASE_URL or DATABASE_URL in server/.env before running tests.');
  }
  const u = new URL(process.env.DATABASE_URL);
  u.searchParams.set('schema', 'sirms_test');
  return u.toString();
}

export default function setup() {
  const testUrl = resolveTestDatabaseUrl();
  execSync('npx prisma migrate deploy', {
    cwd: serverRoot,
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: 'pipe',
  });
}
