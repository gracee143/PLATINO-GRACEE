import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { audit, clientIp } from '../lib/audit.js';
import { forbidden, notFound } from '../lib/errors.js';
import { idParam } from './helpers.js';

const router = Router();

/** Serves an uploaded document after checking the requester may see it. Faculty never can. */
router.get('/:id/file', async (req, res, next) => {
  const id = idParam(req);
  const doc = await prisma.document.findUnique({ where: { id }, include: { student: { select: { userId: true, studentNumber: true, deletedAt: true } } } });
  if (!doc) throw notFound('Document not found.');
  const role = req.user.role;
  const allowed = role === 'ADMIN' || role === 'REGISTRAR' || (role === 'STUDENT' && doc.student.userId === req.user.id && !doc.student.deletedAt);
  if (!allowed) throw forbidden('You are not allowed to view this document.');

  const filePath = path.join(config.uploadDir, path.basename(doc.storedName));
  if (!fs.existsSync(filePath)) throw notFound('The file for this document is missing from storage.');
  await audit({
    userId: req.user.id,
    action: 'DOCUMENT_VIEW',
    entityType: 'Student',
    entityId: doc.studentId,
    summary: `Viewed document "${doc.originalName}" of ${doc.student.studentNumber}`,
    ip: clientIp(req),
  });
  const safeName = doc.originalName.replace(/[\r\n"\\]/g, '');
  res.setHeader('Content-Type', doc.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; object-src 'self'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'");
  const stream = fs.createReadStream(filePath);
  stream.on('error', (err) => {
    if (!res.headersSent) next(err);
    else res.destroy();
  });
  stream.pipe(res);
});

export default router;
