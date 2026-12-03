import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { audit, clientIp } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';
import { notifyUsers } from '../lib/notify.js';
import { buildReport } from '../services/reports.js';
import { idParam, pageParams } from './helpers.js';

const router = Router();

router.get('/', async (req, res) => {
  const where = { userId: req.user.id, ...(req.query.unreadOnly === '1' ? { readAt: null } : {}) };
  const { page, pageSize, skip, take } = pageParams(req.query, 15, 50);
  const [total, unread, items] = await Promise.all([
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId: req.user.id, readAt: null } }),
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
  ]);
  res.json({ total, unread, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)), items });
});

router.get('/unread-count', async (req, res) => {
  const [unread, latest] = await Promise.all([
    prisma.notification.count({ where: { userId: req.user.id, readAt: null } }),
    prisma.notification.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' }, take: 6 }),
  ]);
  res.json({ unread, latest });
});

router.post('/read-all', async (req, res) => {
  await prisma.notification.updateMany({ where: { userId: req.user.id, readAt: null }, data: { readAt: new Date() } });
  res.json({ ok: true });
});

router.post('/:id/read', async (req, res) => {
  const id = idParam(req);
  const n = await prisma.notification.findUnique({ where: { id } });
  if (!n || n.userId !== req.user.id) throw notFound('Notification not found.');
  await prisma.notification.update({ where: { id }, data: { readAt: n.readAt || new Date() } });
  res.json({ ok: true });
});

/** Registrar/admin: send a custom notification to selected students (those with portal accounts). */
router.post('/send', requireRole('ADMIN', 'REGISTRAR'), async (req, res) => {
  const { studentIds, title, message, email } = z
    .object({
      studentIds: z.array(z.coerce.number().int()).min(1, 'Select at least one student.').max(1000),
      title: z.string().trim().min(3, 'Title is required.').max(120),
      message: z.string().trim().min(5, 'Message is required.').max(1000),
      email: z.boolean().optional().default(true),
    })
    .parse(req.body || {});
  const uniqueIds = [...new Set(studentIds)];
  const students = await prisma.student.findMany({ where: { id: { in: uniqueIds }, deletedAt: null }, select: { userId: true } });
  const userIds = students.map((s) => s.userId).filter(Boolean);
  if (!userIds.length) throw badRequest('None of the selected students has a portal account.');
  await notifyUsers(userIds, { type: 'INFO', title, message, link: '/portal' }, { email });
  await audit({ userId: req.user.id, action: 'NOTIFICATION_SENT', summary: `Sent "${title}" to ${userIds.length} student(s)`, ip: clientIp(req) });
  res.json({ sent: userIds.length, withoutAccount: uniqueIds.length - userIds.length });
});

/** Registrar/admin: remind every student with outstanding required documents (respects report filters). */
router.post('/reminders/pending-requirements', requireRole('ADMIN', 'REGISTRAR'), async (req, res) => {
  const filters = req.body || {};
  const report = await buildReport('incomplete', filters);
  const detail = report.sections[1].rows;
  const students = await prisma.student.findMany({ where: { id: { in: detail.map((d) => d.studentId) } }, select: { id: true, userId: true } });
  const userByStudent = new Map(students.map((s) => [s.id, s.userId]));
  let sent = 0;
  for (const d of detail) {
    const userId = userByStudent.get(d.studentId);
    if (!userId) continue;
    await notifyUsers(
      [userId],
      {
        type: 'WARNING',
        title: 'Reminder: outstanding requirements',
        message: `Our records show the following requirement(s) still need action: ${d.outstanding}. Please upload them through the portal or submit them at the Registrar’s Office.`,
        link: '/portal',
      },
      { email: true },
    );
    sent++;
  }
  await audit({ userId: req.user.id, action: 'NOTIFICATION_SENT', summary: `Sent outstanding-requirement reminders to ${sent} student(s)`, ip: clientIp(req) });
  res.json({ sent, withoutAccount: detail.length - sent });
});

export default router;
