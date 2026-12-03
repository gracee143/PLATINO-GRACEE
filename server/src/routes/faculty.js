// Faculty: read-only access to limited information about students in their assigned programs/sections.
import { Router } from 'express';
import { prisma } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { audit, clientIp } from '../lib/audit.js';
import { rowsToCsv } from '../lib/csv.js';
import { notFound } from '../lib/errors.js';
import { RECORD_STATUS_LABELS, ENROLLMENT_STATUS_LABELS, ENROLLMENT_TYPE_LABELS, RECORD_STATUSES } from '../lib/constants.js';
import { fullName } from '../validation/fields.js';
import { loadChecklist, checklistProgress } from '../services/checklist.js';
import { idParam, pageParams } from './helpers.js';

const router = Router();
router.use(requireRole('FACULTY'));

async function scopeWhere(userId) {
  const assignments = await prisma.facultyAssignment.findMany({ where: { userId } });
  if (!assignments.length) return { id: -1 };
  return {
    deletedAt: null,
    OR: assignments.map((a) => (a.section ? { programId: a.programId, section: a.section } : { programId: a.programId })),
  };
}

/** Only non-sensitive academic fields are exposed to faculty. */
const facultyView = (s) => ({
  id: s.id,
  studentNumber: s.studentNumber,
  fullName: fullName(s),
  lastName: s.lastName,
  firstName: s.firstName,
  program: s.program ? { code: s.program.code, name: s.program.name } : null,
  yearLevel: s.yearLevel,
  section: s.section,
  campus: s.campus?.name || null,
  email: s.email,
  enrollmentType: ENROLLMENT_TYPE_LABELS[s.enrollmentType] || s.enrollmentType,
  enrollmentStatus: s.enrollmentStatus,
  enrollmentStatusLabel: ENROLLMENT_STATUS_LABELS[s.enrollmentStatus],
  recordStatus: s.recordStatus,
  recordStatusLabel: RECORD_STATUS_LABELS[s.recordStatus],
});

router.get('/assignments', async (req, res) => {
  const a = await prisma.facultyAssignment.findMany({ where: { userId: req.user.id }, include: { program: true } });
  res.json(a.map((x) => ({ id: x.id, program: x.program.code, programName: x.program.name, section: x.section })));
});

router.get('/summary', async (req, res) => {
  const where = await scopeWhere(req.user.id);
  const groups = await prisma.student.groupBy({ by: ['recordStatus'], where, _count: { _all: true } });
  const counts = Object.fromEntries(RECORD_STATUSES.map((s) => [s, 0]));
  for (const g of groups) counts[g.recordStatus] = g._count._all;
  res.json({ total: Object.values(counts).reduce((a, b) => a + b, 0), counts });
});

function buildFacultyFilter(scope, q) {
  const where = { AND: [scope] };
  const search = typeof q.search === 'string' ? q.search.trim() : '';
  if (search) {
    where.AND.push({ OR: [{ studentNumber: { contains: search, mode: 'insensitive' } }, { lastName: { contains: search, mode: 'insensitive' } }, { firstName: { contains: search, mode: 'insensitive' } }] });
  }
  if (q.recordStatus) where.AND.push({ recordStatus: String(q.recordStatus) });
  if (Number(q.yearLevel)) where.AND.push({ yearLevel: Number(q.yearLevel) });
  return where;
}

router.get('/students/export', async (req, res) => {
  const scope = await scopeWhere(req.user.id);
  const where = buildFacultyFilter(scope, req.query);
  const rows = await prisma.student.findMany({
    where,
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    include: { program: true, campus: true },
  });
  const cols = [
    { key: 'studentNumber', label: 'Student No.' },
    { key: 'fullName', label: 'Name' },
    { key: 'program', label: 'Program' },
    { key: 'yearLevel', label: 'Year Level' },
    { key: 'section', label: 'Section' },
    { key: 'campus', label: 'Campus' },
    { key: 'email', label: 'Email' },
    { key: 'enrollmentType', label: 'Enrollment Type' },
    { key: 'enrollmentStatusLabel', label: 'Enrollment Status' },
    { key: 'recordStatusLabel', label: 'Record Status' },
  ];
  const csv = rowsToCsv(
    cols,
    rows.map((r) => {
      const v = facultyView(r);
      return { ...v, program: v.program?.code || '' };
    }),
  );
  await audit({
    userId: req.user.id,
    action: 'FACULTY_EXPORT',
    entityType: 'Student',
    summary: `Faculty exported ${rows.length} assigned student record(s) to CSV (academic fields only)`,
    ip: clientIp(req),
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="class-roster-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
});

router.get('/students', async (req, res) => {
  const scope = await scopeWhere(req.user.id);
  const where = buildFacultyFilter(scope, req.query);
  const { page, pageSize, skip, take } = pageParams(req.query);
  const [total, rows] = await Promise.all([
    prisma.student.count({ where }),
    prisma.student.findMany({ where, skip, take, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }], include: { program: true, campus: true } }),
  ]);
  res.json({ total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)), items: rows.map(facultyView) });
});

router.get('/students/:id', async (req, res) => {
  const id = idParam(req);
  const scope = await scopeWhere(req.user.id);
  const s = await prisma.student.findFirst({ where: { AND: [scope, { id }] }, include: { program: true, campus: true } });
  if (!s) throw notFound('Student not found in your assigned classes.');
  const checklist = await loadChecklist(id, prisma, { includeDocuments: false });
  res.json({
    student: facultyView(s),
    progress: checklistProgress(checklist),
    requirements: checklist.filter((i) => i.applicable).map((i) => ({ name: i.name, isRequired: i.isRequired, status: i.status })),
  });
});

export default router;
