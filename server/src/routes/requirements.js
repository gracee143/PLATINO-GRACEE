import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { audit, clientIp, diffFields } from '../lib/audit.js';
import { conflict, notFound } from '../lib/errors.js';
import { ENROLLMENT_TYPES } from '../lib/constants.js';
import { parseRequirement } from '../validation/engine.js';
import { syncAllChecklists } from '../services/checklist.js';
import { validateStudents } from '../validation/service.js';
import { idParam } from './helpers.js';

const router = Router();
router.use(requireRole('ADMIN', 'REGISTRAR'));

const schema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,20}$/, 'Code may contain letters, numbers and dashes (2-20 characters).'),
  name: z.string().trim().min(3, 'Name is too short.').max(150),
  description: z.string().trim().max(500).optional().nullable(),
  isRequired: z.boolean(),
  enrollmentTypes: z.array(z.enum(ENROLLMENT_TYPES)).default([]),
  programIds: z.array(z.coerce.number().int().positive()).default([]),
  active: z.boolean().default(true),
  sortOrder: z.coerce.number().int().default(0),
});

const toData = (i) => ({
  code: i.code,
  name: i.name,
  description: i.description || null,
  isRequired: i.isRequired,
  enrollmentTypes: JSON.stringify(i.enrollmentTypes),
  programIds: JSON.stringify(i.programIds),
  active: i.active,
  sortOrder: i.sortOrder,
});

async function refresh(req, reason) {
  await syncAllChecklists(prisma);
  return validateStudents('ALL', { actorId: req.user.id, scope: 'CATALOGUE_CHANGE', reason, recordRun: true, email: false });
}

router.get('/', async (req, res) => {
  const [rows, grouped] = await Promise.all([
    prisma.requirement.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
    prisma.studentRequirement.groupBy({ by: ['requirementId', 'status'], where: { student: { deletedAt: null } }, _count: { _all: true } }),
  ]);
  const counts = {};
  for (const g of grouped) {
    counts[g.requirementId] = counts[g.requirementId] || { PENDING: 0, SUBMITTED: 0, VERIFIED: 0, REJECTED: 0 };
    counts[g.requirementId][g.status] = g._count._all;
  }
  res.json(rows.map((r) => ({ ...parseRequirement(r), counts: counts[r.id] || { PENDING: 0, SUBMITTED: 0, VERIFIED: 0, REJECTED: 0 } })));
});

router.post('/', async (req, res) => {
  const input = schema.parse(req.body || {});
  if (await prisma.requirement.findUnique({ where: { code: input.code } })) throw conflict(`Requirement code ${input.code} is already used.`);
  const r = await prisma.requirement.create({ data: toData(input) });
  await audit({
    userId: req.user.id,
    action: 'REQUIREMENT_CREATE',
    entityType: 'Requirement',
    entityId: r.id,
    summary: `Added requirement ${r.code} (${r.name})`,
    ip: clientIp(req),
  });
  const summary = await refresh(req, `Requirement ${r.code} added`);
  res.status(201).json({ requirement: parseRequirement(r), revalidated: summary.checked });
});

router.put('/:id', async (req, res) => {
  const id = idParam(req);
  const before = await prisma.requirement.findUnique({ where: { id } });
  if (!before) throw notFound('Requirement not found.');
  const input = schema.parse({ ...req.body, code: before.code });
  const after = await prisma.requirement.update({ where: { id }, data: toData(input) });
  const changes = diffFields(before, after, {
    name: 'Name',
    description: 'Description',
    isRequired: 'Required',
    enrollmentTypes: 'Enrollment types',
    programIds: 'Programs',
    active: 'Active',
    sortOrder: 'Order',
  });
  await audit({
    userId: req.user.id,
    action: 'REQUIREMENT_UPDATE',
    entityType: 'Requirement',
    entityId: id,
    summary: `Updated requirement ${after.code}: ${changes.map((c) => c.label).join(', ') || 'no changes'}`,
    details: { changes },
    ip: clientIp(req),
  });
  const summary = changes.length ? await refresh(req, `Requirement ${after.code} updated`) : { checked: 0 };
  res.json({ requirement: parseRequirement(after), revalidated: summary.checked });
});

router.patch('/:id/toggle', async (req, res) => {
  const id = idParam(req);
  const { active } = z.object({ active: z.boolean() }).parse(req.body || {});
  const r = await prisma.requirement.update({ where: { id }, data: { active } });
  await audit({
    userId: req.user.id,
    action: active ? 'REQUIREMENT_ACTIVATED' : 'REQUIREMENT_DEACTIVATED',
    entityType: 'Requirement',
    entityId: id,
    summary: `${active ? 'Activated' : 'Deactivated'} requirement ${r.code} (${r.name})`,
    ip: clientIp(req),
  });
  const summary = await refresh(req, `Requirement ${r.code} ${active ? 'activated' : 'deactivated'}`);
  res.json({ requirement: parseRequirement(r), revalidated: summary.checked });
});

export default router;
