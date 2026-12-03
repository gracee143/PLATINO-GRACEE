import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import express, { Router } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { prisma } from './db.js';
import { errorHandler } from './lib/errors.js';
import { invalidateDashboardCache } from './services/dashboard.js';
import { ensureCsrfCookie, csrfProtection } from './middleware/csrf.js';
import { authenticate, requireOnboarded } from './middleware/auth.js';
import authRouter from './routes/auth.js';
import lookupsRouter from './routes/lookups.js';
import studentsRouter from './routes/students.js';
import studentRequirementsRouter from './routes/studentRequirements.js';
import documentsRouter from './routes/documents.js';
import portalRouter from './routes/portal.js';
import facultyRouter from './routes/faculty.js';
import validationRouter from './routes/validation.js';
import rulesRouter from './routes/rules.js';
import requirementsRouter from './routes/requirements.js';
import reportsRouter, { dashboardRouter } from './routes/reports.js';
import notificationsRouter from './routes/notifications.js';
import adminRouter from './routes/admin.js';

const COMPRESSIBLE_TYPE = /^(text\/|application\/(json|javascript|sql|xml|xhtml\+xml)|image\/svg\+xml)/i;

/** Lightweight gzip compression for JSON, CSV, HTML, JS and CSS responses (no extra dependency). */
function gzipMiddleware(req, res, next) {
  if (req.method === 'HEAD' || !/\bgzip\b/i.test(req.get('Accept-Encoding') || '')) return next();
  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  let decided = false;
  let gzip = null;
  let waitingOnRes = false;
  let waitingOnGzip = false;

  const decide = (chunk) => {
    if (decided) return;
    decided = true;
    const status = res.statusCode;
    const ct = String(res.getHeader('Content-Type') || '');
    const ce = res.getHeader('Content-Encoding');
    const cl = Number(res.getHeader('Content-Length') || 0);
    if (
      res.headersSent ||
      ce ||
      status < 200 ||
      status === 204 ||
      status === 206 ||
      status === 304 ||
      !COMPRESSIBLE_TYPE.test(ct) ||
      (cl > 0 && cl < 1024)
    ) {
      return;
    }
    const isData = typeof chunk === 'string' || Buffer.isBuffer(chunk) || chunk instanceof Uint8Array;
    if (!cl && (!isData || Buffer.byteLength(chunk) < 1024)) return;
    res.setHeader('Content-Encoding', 'gzip');
    res.append('Vary', 'Accept-Encoding');
    res.removeHeader('Content-Length');
    const etag = res.getHeader('ETag');
    if (typeof etag === 'string' && !etag.startsWith('W/')) res.setHeader('ETag', `W/${etag}`);
    gzip = zlib.createGzip({ level: 6 });
    gzip.on('data', (buf) => {
      if (!origWrite(buf)) {
        waitingOnRes = true;
        gzip.pause();
      }
    });
    res.on('drain', () => {
      if (waitingOnRes) {
        waitingOnRes = false;
        waitingOnGzip = false;
        gzip.resume();
      }
    });
    gzip.on('drain', () => {
      if (waitingOnGzip && !waitingOnRes) {
        waitingOnGzip = false;
        res.emit('drain');
      }
    });
    gzip.on('end', () => {
      if (!res.writableEnded) origEnd();
    });
    gzip.on('error', () => {
      if (!res.writableEnded) origEnd();
    });
    res.on('close', () => {
      if (!res.writableFinished && gzip && !gzip.destroyed) gzip.destroy();
    });
  };

  res.write = (chunk, encoding, cb) => {
    decide(chunk);
    if (gzip) {
      const ok = typeof encoding === 'function' ? gzip.write(chunk, encoding) : gzip.write(chunk, encoding, cb);
      if (!ok) waitingOnGzip = true;
      return ok;
    }
    return origWrite(chunk, encoding, cb);
  };
  res.end = (chunk, encoding, cb) => {
    if (typeof chunk === 'function') {
      cb = chunk;
      chunk = undefined;
      encoding = undefined;
    } else if (typeof encoding === 'function') {
      cb = encoding;
      encoding = undefined;
    }
    decide(chunk);
    if (gzip) {
      if (chunk !== undefined && chunk !== null) gzip.end(chunk, encoding, cb);
      else gzip.end(cb);
      return res;
    }
    return origEnd(chunk, encoding, cb);
  };
  next();
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'self'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: process.env.COOKIE_SECURE === 'true' ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(gzipMiddleware);
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(cookieParser());

  app.use('/api', ensureCsrfCookie, csrfProtection, (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      res.on('finish', () => {
        if (res.statusCode < 400) invalidateDashboardCache();
      });
    }
    next();
  });

  app.get('/api/health', async (req, res) => {
    try {
      await prisma.setting.findFirst({ select: { key: true } });
      return res.json({ status: 'ok', database: 'ok', uptimeSeconds: Math.round(process.uptime()), time: new Date().toISOString() });
    } catch {
      return res.status(503).json({ status: 'degraded', database: 'error', time: new Date().toISOString() });
    }
  });
  app.use('/api/auth', authRouter);

  const api = Router();
  api.use(authenticate, requireOnboarded);
  api.use('/lookups', lookupsRouter);
  api.use('/students', studentsRouter);
  api.use('/student-requirements', studentRequirementsRouter);
  api.use('/documents', documentsRouter);
  api.use('/portal', portalRouter);
  api.use('/faculty', facultyRouter);
  api.use('/validation', validationRouter);
  api.use('/rules', rulesRouter);
  api.use('/requirements', requirementsRouter);
  api.use('/dashboard', dashboardRouter);
  api.use('/reports', reportsRouter);
  api.use('/notifications', notificationsRouter);
  api.use('/admin', adminRouter);
  app.use('/api', api);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // Serve the built React app (npm run build) from the same origin in production.
  if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
    app.use('/assets', express.static(path.join(config.clientDist, 'assets'), { maxAge: '1y', immutable: true }));
    app.use(express.static(config.clientDist, { index: false, maxAge: '1h' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET') return next();
      res.setHeader('Cache-Control', 'no-cache');
      return res.sendFile(path.join(config.clientDist, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
