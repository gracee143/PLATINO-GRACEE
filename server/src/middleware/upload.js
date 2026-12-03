import fs from 'node:fs';
import crypto from 'node:crypto';
import multer from 'multer';
import { config } from '../config.js';
import { HttpError } from '../lib/errors.js';

export const ALLOWED_DOC_TYPES = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
};

fs.mkdirSync(config.uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    fs.mkdirSync(config.uploadDir, { recursive: true });
    cb(null, config.uploadDir);
  },
  filename: (req, file, cb) => cb(null, `${crypto.randomBytes(16).toString('hex')}${ALLOWED_DOC_TYPES[file.mimetype] || ''}`),
});

/** Single requirement document (PDF/JPG/PNG, max size from config), field name "file". */
export const uploadDocument = multer({
  storage,
  limits: { fileSize: config.maxUploadBytes, files: 1 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_DOC_TYPES[file.mimetype]) return cb(null, true);
    return cb(new HttpError(400, 'Only PDF, JPG and PNG files are accepted.'));
  },
}).single('file');

/** Checks the file's real content (magic bytes) matches its declared type; deletes it otherwise. */
export function assertFileSignature(file) {
  if (!file) throw new HttpError(400, 'Please choose a file to upload.');
  const fd = fs.openSync(file.path, 'r');
  const buf = Buffer.alloc(8);
  fs.readSync(fd, buf, 0, 8, 0);
  fs.closeSync(fd);
  const isPdf = buf.subarray(0, 5).toString('latin1') === '%PDF-';
  const isPng = buf.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const ok =
    (file.mimetype === 'application/pdf' && isPdf) ||
    (file.mimetype === 'image/png' && isPng) ||
    (file.mimetype === 'image/jpeg' && isJpg);
  if (!ok) {
    fs.rmSync(file.path, { force: true });
    throw new HttpError(400, 'The file content does not match its type. Please upload a genuine PDF, JPG or PNG file.');
  }
}

/** CSV upload kept in memory (max 5 MB), field name "file". */
export const uploadCsv = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (/\.csv$/i.test(file.originalname)) return cb(null, true);
    return cb(new HttpError(400, 'Please upload a .csv file.'));
  },
}).single('file');

/** JSON backup upload kept in memory (max 100 MB), field name "file". */
export const uploadBackup = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (/\.json$/i.test(file.originalname)) return cb(null, true);
    return cb(new HttpError(400, 'Please upload a .json backup file.'));
  },
}).single('file');
