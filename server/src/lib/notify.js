import { prisma as defaultPrisma } from '../db.js';
import { config } from '../config.js';
import { sendMail } from './mailer.js';

/**
 * Creates in-app notifications (and optionally emails) for the given users.
 * payload: { type, title, message, link }
 */
export async function notifyUsers(userIds, payload, { email = false } = {}, db = defaultPrisma) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return 0;
  await db.notification.createMany({
    data: ids.map((userId) => ({
      userId,
      type: payload.type || 'INFO',
      title: payload.title,
      message: payload.message,
      link: payload.link || null,
    })),
  });
  if (email) {
    const users = await db.user.findMany({ where: { id: { in: ids }, active: true }, select: { email: true } });
    const link = payload.link ? `\n\nOpen: ${config.appUrl}${payload.link}` : '';
    for (const u of users) {
      // fire and forget - email must never block or fail the request
      sendMail({
        to: u.email,
        subject: `[CHMSU Registrar] ${payload.title}`,
        text: `${payload.message}${link}\n\n- Office of the University Registrar, Carlos Hilado Memorial State University\nThis is an automated message from the Student Records System.`,
      });
    }
  }
  return ids.length;
}

/** Notifies the portal account linked to a student record, if any. */
export async function notifyStudent(studentId, payload, opts = {}, db = defaultPrisma) {
  const s = await db.student.findUnique({ where: { id: studentId }, select: { userId: true } });
  if (!s?.userId) return 0;
  return notifyUsers([s.userId], payload, opts, db);
}

/** Notifies all active registrar staff. */
export async function notifyRegistrars(payload, opts = {}, db = defaultPrisma) {
  const staff = await db.user.findMany({ where: { role: 'REGISTRAR', active: true }, select: { id: true } });
  return notifyUsers(
    staff.map((u) => u.id),
    payload,
    opts,
    db,
  );
}
