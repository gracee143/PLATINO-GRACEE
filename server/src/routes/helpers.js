import { notFound } from '../lib/errors.js';

/** Parses a positive integer route parameter or throws 404. */
export function idParam(req, name = 'id') {
  const n = Number(req.params[name]);
  if (!Number.isInteger(n) || n <= 0) throw notFound();
  return n;
}

export function pageParams(q, def = 20, max = 100) {
  const page = Math.max(1, Number.parseInt(q.page, 10) || 1);
  const pageSize = Math.min(max, Math.max(5, Number.parseInt(q.pageSize, 10) || def));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export const userName = (u) => (u ? `${u.firstName} ${u.lastName}` : null);
