import { prisma as defaultPrisma } from '../db.js';

/**
 * Writes an audit-trail entry. Never pass passwords or tokens in details.
 */
export async function audit(
  { userId = null, action, entityType = null, entityId = null, summary, details = null, ip = null },
  db = defaultPrisma,
) {
  try {
    await db.auditLog.create({
      data: {
        userId,
        action,
        entityType,
        entityId,
        summary,
        details: details ? JSON.stringify(details) : null,
        ip,
      },
    });
  } catch (err) {
    console.error('[audit] failed to write audit log:', err.message);
  }
}

/** Field-level differences between two plain objects for the change history. */
export function diffFields(before, after, labels) {
  const changes = [];
  for (const [field, label] of Object.entries(labels)) {
    const a = before?.[field] ?? null;
    const b = after?.[field] ?? null;
    const norm = (v) => (v === '' ? null : v);
    if (String(norm(a)) !== String(norm(b))) changes.push({ field, label, from: norm(a), to: norm(b) });
  }
  return changes;
}

export const clientIp = (req) => req?.ip || req?.socket?.remoteAddress || null;
