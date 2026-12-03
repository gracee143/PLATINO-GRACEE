import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { audit, clientIp } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';
import { validateStudents, startBatchValidationJob, getValidationJob, getActiveValidationJob } from '../validation/service.js';
import { buildStudentWhere } from '../services/students.js';
import { listDuplicatePairs, markNotDuplicate, mergeStudents } from '../services/duplicates.js';
import { fullName } from '../validation/fields.js';
import { idParam, pageParams, userName } from './helpers.js';

const router = Router();
router.use(requireRole('ADMIN', 'REGISTRAR'));

router.post('/run', async (req, res) => {
  const body = req.body || {};
  const isAsync = body.async === true || req.query.async === 'true';
  let ids;
  let scope = 'ALL';
  if (Array.isArray(body.studentIds) && body.studentIds.length) {
    ids = body.studentIds.map((x) => Number.parseInt(x, 10)).filter((n) => Number.isInteger(n) && n > 0);
    if (!ids.length) throw badRequest('Select at least one valid student record.');
    scope = 'SELECTED';
  } else {
    const hasFilter = ['programId', 'campusId', 'recordStatus', 'enrollmentType', 'yearLevel'].some((k) => body[k]);
    ids = hasFilter
      ? (await prisma.student.findMany({ where: buildStudentWhere(body), select: { id: true } })).map((s) => s.id)
      : 'ALL';
    if (hasFilter) scope = 'FILTERED';
  }
  const opts = {
    actorId: req.user.id,
    scope,
    reason: 'Batch validation',
    recordRun: true,
  };
  if (isAsync) {
    const job = await startBatchValidationJob(ids, opts);
    return res.status(202).json(job);
  }
  const summary = await validateStudents(ids, opts);
  const { results, ...rest } = summary;
  return res.json(rest);
});

router.get('/jobs/active', (req, res) => {
  res.json(getActiveValidationJob());
});

router.get('/jobs/:jobId', (req, res) => {
  const job = getValidationJob(req.params.jobId);
  if (!job) throw notFound('Validation job not found.');
  res.json(job);
});

router.get('/runs', async (req, res) => {
  const runs = await prisma.validationRun.findMany({
    orderBy: { startedAt: 'desc' },
    take: 20,
    include: { triggeredBy: { select: { firstName: true, lastName: true } } },
  });
  res.json(
    runs.map((r) => ({
      ...r,
      summary: JSON.parse(r.summary || '{}'),
      triggeredBy: userName(r.triggeredBy) || 'System',
    })),
  );
});

router.get('/flags', async (req, res) => {
  const q = req.query;
  const where = { student: { deletedAt: null } };
  where.status = ['OPEN', 'RESOLVED', 'DISMISSED'].includes(q.status) ? q.status : 'OPEN';
  if (q.ruleCode) where.ruleCode = String(q.ruleCode);
  if (q.category) where.category = String(q.category);
  if (q.severity) where.severity = String(q.severity);
  if (q.includeAdvisory !== '1') where.statusEffect = { not: 'ADVISORY' };
  if (Number(q.programId)) where.student.programId = Number(q.programId);
  if (Number(q.campusId)) where.student.campusId = Number(q.campusId);
  if (q.search) {
    const s = String(q.search).trim();
    where.student.OR = [{ studentNumber: { contains: s, mode: 'insensitive' } }, { lastName: { contains: s, mode: 'insensitive' } }, { firstName: { contains: s, mode: 'insensitive' } }];
  }
  const { page, pageSize, skip, take } = pageParams(q, 25);
  const [total, rows] = await Promise.all([
    prisma.validationFlag.count({ where }),
    prisma.validationFlag.findMany({
      where,
      skip,
      take,
      orderBy: where.status === 'OPEN' ? [{ createdAt: 'desc' }] : [{ resolvedAt: 'desc' }],
      include: {
        student: { include: { program: true, campus: true } },
        rule: { select: { name: true } },
        resolvedBy: { select: { firstName: true, lastName: true } },
      },
    }),
  ]);
  res.json({
    total,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
    items: rows.map((f) => ({
      id: f.id,
      ruleCode: f.ruleCode,
      ruleName: f.rule?.name,
      category: f.category,
      severity: f.severity,
      statusEffect: f.statusEffect,
      message: f.message,
      guidance: f.guidance,
      status: f.status,
      createdAt: f.createdAt,
      resolvedAt: f.resolvedAt,
      resolvedBy: userName(f.resolvedBy),
      resolutionNote: f.resolutionNote,
      student: {
        id: f.student.id,
        studentNumber: f.student.studentNumber,
        name: fullName(f.student),
        program: f.student.program?.code || null,
        campus: f.student.campus?.name || null,
        recordStatus: f.student.recordStatus,
      },
    })),
  });
});

router.post('/flags/:id/dismiss', async (req, res) => {
  const id = idParam(req);
  const { reason } = z.object({ reason: z.string().trim().min(5, 'Explain why this flag is being dismissed (at least 5 characters).').max(300) }).parse(req.body || {});
  const flag = await prisma.validationFlag.findUnique({ where: { id }, include: { student: { select: { studentNumber: true } } } });
  if (!flag) throw notFound('Flag not found.');
  if (flag.status !== 'OPEN') throw badRequest('Only open flags can be dismissed.');
  await prisma.validationFlag.update({
    where: { id },
    data: { status: 'DISMISSED', resolvedAt: new Date(), resolvedById: req.user.id, resolutionNote: `Dismissed: ${reason}` },
  });
  await audit({
    userId: req.user.id,
    action: 'FLAG_DISMISSED',
    entityType: 'Student',
    entityId: flag.studentId,
    summary: `Dismissed ${flag.ruleCode} on ${flag.student.studentNumber}: ${reason}`,
    ip: clientIp(req),
  });
  await validateStudents([flag.studentId], { actorId: req.user.id, reason: `Flag ${flag.ruleCode} dismissed` });
  res.json({ ok: true });
});

router.post('/flags/:id/reopen', async (req, res) => {
  const id = idParam(req);
  const flag = await prisma.validationFlag.findUnique({ where: { id }, include: { student: { select: { studentNumber: true, deletedAt: true } } } });
  if (!flag) throw notFound('Flag not found.');
  if (flag.student.deletedAt) throw badRequest('Cannot reopen a flag on an archived student record.');
  if (flag.status !== 'DISMISSED') throw badRequest('Only dismissed flags can be reopened.');
  await prisma.validationFlag.update({ where: { id }, data: { status: 'OPEN', resolvedAt: null, resolvedById: null, resolutionNote: null } });
  await audit({
    userId: req.user.id,
    action: 'FLAG_REOPENED',
    entityType: 'Student',
    entityId: flag.studentId,
    summary: `Reopened ${flag.ruleCode} on ${flag.student.studentNumber}`,
    ip: clientIp(req),
  });
  await validateStudents([flag.studentId], { actorId: req.user.id, reason: `Flag ${flag.ruleCode} reopened` });
  res.json({ ok: true });
});

router.get('/duplicates', async (req, res) => {
  res.json(await listDuplicatePairs(prisma, { withChecklists: true }));
});

router.post('/duplicates/not-duplicate', async (req, res) => {
  const { aId, bId, note } = z
    .object({ aId: z.coerce.number().int(), bId: z.coerce.number().int(), note: z.string().trim().max(300).optional() })
    .parse(req.body || {});
  await markNotDuplicate(aId, bId, note, req.user, clientIp(req));
  res.json({ ok: true });
});

router.post('/duplicates/merge', async (req, res) => {
  const { primaryId, secondaryId, note } = z
    .object({ primaryId: z.coerce.number().int(), secondaryId: z.coerce.number().int(), note: z.string().trim().max(300).optional() })
    .parse(req.body || {});
  res.json(await mergeStudents(primaryId, secondaryId, note, req.user, clientIp(req)));
});

export default router;
