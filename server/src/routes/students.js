import { Router } from 'express';
import { z } from 'zod';
import { stringify } from 'csv-stringify/sync';
import { prisma } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { uploadCsv } from '../middleware/upload.js';
import { audit, clientIp } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';
import { csvSafe } from '../lib/csv.js';
import { notifyStudent } from '../lib/notify.js';
import { RECORD_STATUS_LABELS, ENROLLMENT_STATUS_LABELS } from '../lib/constants.js';
import {
  listStudents,
  buildStudentWhere,
  createStudent,
  updateStudent,
  archiveStudent,
  restoreStudent,
  changeEnrollmentStatus,
  importStudents,
  serializeStudent,
  studentToCsvRow,
  CSV_COLUMNS,
} from '../services/students.js';
import { loadChecklist, checklistProgress } from '../services/checklist.js';
import { validateStudents, evaluateOne } from '../validation/service.js';
import { idParam, userName } from './helpers.js';

const router = Router();
router.use(requireRole('ADMIN', 'REGISTRAR'));

const actorOf = (req) => ({ actor: req.user, ip: clientIp(req) });

router.get('/', async (req, res) => {
  res.json(await listStudents(req.query));
});

router.get('/export', async (req, res) => {
  const rows = await prisma.student.findMany({
    where: buildStudentWhere(req.query),
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    include: { program: true, campus: true },
  });
  const cols = [...CSV_COLUMNS, 'recordStatus'];
  const data = [cols, ...rows.map((s) => cols.map((c) => csvSafe(studentToCsvRow(s)[c])))];
  await audit({ userId: req.user.id, action: 'STUDENT_EXPORT', entityType: 'Student', summary: `Exported ${rows.length} student records to CSV`, ip: clientIp(req) });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="chmsu-students-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(`﻿${stringify(data)}`);
});

router.get('/import-template', (req, res) => {
  const example1 = {
    studentNumber: '',
    lastName: 'Dela Cruz',
    firstName: 'Juan',
    middleName: 'Santos',
    suffix: '',
    birthdate: '2007-05-14',
    sex: 'Male',
    civilStatus: 'Single',
    contactNumber: '09171234567',
    email: 'juan.delacruz@example.com',
    province: 'Negros Occidental',
    city: 'Talisay City',
    barangay: 'Zone 12',
    streetAddress: '123 Rizal St.',
    guardianName: 'Maria Dela Cruz',
    guardianContact: '09181234567',
    guardianRelationship: 'Mother',
    previousSchool: '',
    programCode: 'BSIS',
    yearLevel: '1',
    section: '1A',
    campus: 'Alijis',
    academicYear: '2026-2027',
    semester: '1st Semester',
    enrollmentType: 'New',
    enrollmentStatus: 'Pending',
  };
  const example2 = {
    ...example1,
    lastName: 'Garcia',
    firstName: 'Ana',
    middleName: 'Lopez',
    birthdate: '2005-11-02',
    sex: 'Female',
    email: 'ana.garcia@example.com',
    guardianName: '',
    guardianContact: '',
    guardianRelationship: '',
    previousSchool: 'University of St. La Salle',
    yearLevel: '2',
    section: '2B',
    enrollmentType: 'Transferee',
  };
  const data = [CSV_COLUMNS, CSV_COLUMNS.map((c) => example1[c]), CSV_COLUMNS.map((c) => example2[c])];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="chmsu-student-import-template.csv"');
  res.send(`﻿${stringify(data)}`);
});

router.post('/import', uploadCsv, async (req, res) => {
  if (!req.file) throw badRequest('Please choose a CSV file.');
  const dryRun = req.body?.dryRun === 'true' || req.body?.dryRun === true;
  res.json(await importStudents(req.file.buffer, { dryRun, actor: req.user, ip: clientIp(req) }));
});

router.post('/', async (req, res) => {
  const { student, validation } = await createStudent(req.body || {}, actorOf(req));
  const openIssues = await prisma.validationFlag.count({ where: { studentId: student.id, status: 'OPEN', statusEffect: { not: 'ADVISORY' } } });
  res.status(201).json({ id: student.id, studentNumber: student.studentNumber, recordStatus: validation?.results?.[0]?.status, openIssues });
});

router.get('/:id', async (req, res) => {
  const id = idParam(req);
  const s = await prisma.student.findUnique({
    where: { id },
    include: { program: true, campus: true, user: { select: { id: true, email: true, active: true, lastLoginAt: true, privacyAcceptedAt: true } } },
  });
  if (!s) throw notFound('Student record not found.');
  const [checklist, flags, history, evaluation, mergedInto] = await Promise.all([
    loadChecklist(id),
    prisma.validationFlag.findMany({
      where: { studentId: id },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: { rule: { select: { name: true, type: true } }, resolvedBy: { select: { firstName: true, lastName: true } } },
      take: 200,
    }),
    prisma.statusHistory.findMany({
      where: { studentId: id },
      orderBy: { changedAt: 'desc' },
      include: { changedBy: { select: { firstName: true, lastName: true } } },
      take: 50,
    }),
    s.deletedAt ? null : evaluateOne(id),
    s.mergedIntoId ? prisma.student.findUnique({ where: { id: s.mergedIntoId }, select: { id: true, studentNumber: true } }) : null,
  ]);
  res.json({
    student: { ...serializeStudent(s), account: s.user, mergedInto },
    checklist,
    progress: checklistProgress(checklist),
    flags: flags.map((f) => ({
      id: f.id,
      ruleCode: f.ruleCode,
      ruleName: f.rule?.name,
      category: f.category,
      severity: f.severity,
      statusEffect: f.statusEffect,
      message: f.message,
      guidance: f.guidance,
      detail: JSON.parse(f.detail || '{}'),
      status: f.status,
      createdAt: f.createdAt,
      resolvedAt: f.resolvedAt,
      resolvedBy: userName(f.resolvedBy),
      resolutionNote: f.resolutionNote,
    })),
    ruleResults: evaluation
      ? evaluation.results.map((r) => ({
          ruleCode: r.ruleCode,
          ruleName: r.ruleName,
          category: r.category,
          severity: r.severity,
          statusEffect: r.statusEffect,
          outcome: r.outcome,
          note: r.note,
          findings: r.findings.map((f) => ({ message: f.message, fingerprint: f.fingerprint })),
        }))
      : [],
    statusHistory: history.map((h) => ({
      id: h.id,
      kind: h.kind,
      from: h.fromStatus,
      to: h.toStatus,
      fromLabel: h.kind === 'RECORD' ? RECORD_STATUS_LABELS[h.fromStatus] : ENROLLMENT_STATUS_LABELS[h.fromStatus],
      toLabel: h.kind === 'RECORD' ? RECORD_STATUS_LABELS[h.toStatus] : ENROLLMENT_STATUS_LABELS[h.toStatus],
      reason: h.reason,
      changedBy: userName(h.changedBy) || 'System',
      changedAt: h.changedAt,
    })),
  });
});

router.get('/:id/history', async (req, res) => {
  const id = idParam(req);
  const logs = await prisma.auditLog.findMany({
    where: { entityType: 'Student', entityId: id },
    orderBy: { createdAt: 'desc' },
    include: { user: { select: { firstName: true, lastName: true, role: true } } },
    take: 200,
  });
  res.json(
    logs.map((l) => ({
      id: l.id,
      action: l.action,
      summary: l.summary,
      details: l.details ? JSON.parse(l.details) : null,
      user: userName(l.user) || 'System',
      role: l.user?.role,
      createdAt: l.createdAt,
    })),
  );
});

router.put('/:id', async (req, res) => {
  const id = idParam(req);
  const { changes, validation } = await updateStudent(id, req.body || {}, actorOf(req));
  const openIssues = await prisma.validationFlag.count({ where: { studentId: id, status: 'OPEN', statusEffect: { not: 'ADVISORY' } } });
  res.json({ id, changes: changes.length, recordStatus: validation?.results?.[0]?.status, openIssues });
});

router.delete('/:id', async (req, res) => {
  const id = idParam(req);
  await archiveStudent(id, req.body?.reason ? String(req.body.reason).slice(0, 300) : null, actorOf(req));
  res.json({ ok: true });
});

router.post('/:id/restore', async (req, res) => {
  const id = idParam(req);
  await restoreStudent(id, actorOf(req));
  res.json({ ok: true });
});

router.post('/:id/validate', async (req, res) => {
  const id = idParam(req);
  const s = await prisma.student.findUnique({ where: { id }, select: { deletedAt: true } });
  if (!s || s.deletedAt) throw notFound('Student record not found.');
  const summary = await validateStudents([id], { actorId: req.user.id, scope: 'SINGLE', reason: 'Validated on demand' });
  res.json({
    status: summary.results[0]?.status,
    flagsCreated: summary.flagsCreated,
    flagsResolved: summary.flagsResolved,
    openIssues: summary.results[0]?.openIssues ?? 0,
  });
});

router.patch('/:id/enrollment-status', async (req, res) => {
  const id = idParam(req);
  const { status, reason } = z.object({ status: z.string(), reason: z.string().max(300).optional().nullable() }).parse(req.body || {});
  const s = await changeEnrollmentStatus(id, status, reason, actorOf(req));
  res.json({ enrollmentStatus: s.enrollmentStatus });
});

router.post('/:id/remind', async (req, res) => {
  const id = idParam(req);
  const { message } = z.object({ message: z.string().trim().max(1000).optional() }).parse(req.body || {});
  const s = await prisma.student.findUnique({ where: { id } });
  if (!s || s.deletedAt) throw notFound('Student record not found.');
  if (!s.userId) throw badRequest('This student has no portal account, so a notification cannot be delivered.');
  const checklist = await loadChecklist(id, prisma, { includeDocuments: false });
  const outstanding = checklist.filter((i) => i.applicable && i.isRequired && ['PENDING', 'REJECTED'].includes(i.status));
  const body =
    message ||
    (outstanding.length
      ? `Please submit the following requirement(s) through your portal or at the Registrar's Office: ${outstanding.map((i) => i.name).join(', ')}.`
      : 'Please log in to the student portal and review your record.');
  await notifyStudent(id, { type: 'WARNING', title: 'Reminder from the Registrar’s Office', message: body, link: '/portal' }, { email: true });
  await audit({ userId: req.user.id, action: 'NOTIFICATION_SENT', entityType: 'Student', entityId: id, summary: `Sent reminder to ${s.studentNumber}`, ip: clientIp(req) });
  res.json({ ok: true });
});

export default router;
