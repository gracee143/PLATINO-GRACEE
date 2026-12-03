import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { config } from '../config.js';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (msg, details) => new HttpError(400, msg, details);
export const notFound = (msg = 'Not found') => new HttpError(404, msg);
export const forbidden = (msg = 'You do not have permission to perform this action.') => new HttpError(403, msg);
export const conflict = (msg) => new HttpError(409, msg);

export function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    const fields = {};
    for (const issue of err.issues) {
      const key = issue.path.join('.') || '_';
      if (!fields[key]) fields[key] = issue.message;
    }
    return res.status(400).json({ error: 'Please correct the highlighted fields.', fields });
  }
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, ...(err.details ? { details: err.details } : {}) });
  }
  if (err?.name === 'MulterError') {
    let msg = err.message;
    if (err.code === 'LIMIT_FILE_SIZE') {
      const maxMb = req.path.includes('/restore')
        ? 100
        : req.path.includes('/import')
          ? 5
          : Math.max(1, Math.round(config.maxUploadBytes / (1024 * 1024)));
      msg = `File is too large. Maximum size is ${maxMb} MB.`;
    }
    return res.status(400).json({ error: msg });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'A record with the same unique value already exists.' });
    if (err.code === 'P2003') return res.status(400).json({ error: 'A referenced record does not exist.' });
    if (err.code === 'P2025') return res.status(404).json({ error: 'Record not found.' });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON body.' });
  }
  // Log only the error itself - never request bodies (may contain personal data or passwords).
  console.error(`[error] ${req.method} ${req.path}:`, err?.stack || err);
  return res.status(500).json({ error: 'An unexpected error occurred. Please try again.' });
}
