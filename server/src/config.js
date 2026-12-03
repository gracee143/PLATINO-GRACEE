import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

export const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

dotenv.config({ path: path.join(SERVER_ROOT, '.env') });

const int = (v, d) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) ? n : d;
};

const resolveDir = (p, fallback) => path.resolve(SERVER_ROOT, p || fallback);

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  isTest: process.env.NODE_ENV === 'test' || !!process.env.VITEST,
  port: int(process.env.PORT, 4000),
  jwtSecret: process.env.JWT_SECRET || 'dev-insecure-secret-change-me',
  sessionTimeoutMinutes: int(process.env.SESSION_TIMEOUT_MINUTES, 30),
  loginMaxAttempts: int(process.env.LOGIN_MAX_ATTEMPTS, 5),
  loginLockMinutes: int(process.env.LOGIN_LOCK_MINUTES, 15),
  loginRateLimitMax: int(process.env.LOGIN_RATE_LIMIT_MAX, 30),
  uploadDir: resolveDir(process.env.UPLOAD_DIR, './uploads'),
  maxUploadBytes: int(process.env.MAX_UPLOAD_MB, 5) * 1024 * 1024,
  logDir: resolveDir(process.env.LOG_DIR, './logs'),
  appUrl: process.env.APP_URL || 'http://localhost:5173',
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: int(process.env.SMTP_PORT, 587),
    secure: String(process.env.SMTP_SECURE || 'false') === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || 'CHMSU Registrar <registrar@chmsu.edu.ph>',
  },
  clientDist: path.resolve(SERVER_ROOT, '../client/dist'),
};
