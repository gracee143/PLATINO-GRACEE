import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { defineConfig } from 'vitest/config';

const serverRoot = path.dirname(fileURLToPath(import.meta.url));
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

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['./tests/globalSetup.js'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: resolveTestDatabaseUrl(),
      UPLOAD_DIR: './uploads-test',
      LOG_DIR: './logs-test',
      LOGIN_RATE_LIMIT_MAX: '10000',
      JWT_SECRET: 'test-secret-for-automated-tests-only',
    },
    fileParallelism: false,
    testTimeout: 120000,
    hookTimeout: 600000,
  },
});
