import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { audit, clientIp, diffFields } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import {
  ENROLLMENT_TYPES,
  RULE_CATEGORIES,
  RULE_CATEGORY_LABELS,
  SEVERITIES,
  STATUS_EFFECTS,
  STATUS_EFFECT_LABELS,
} from '../lib/constants.js';
import { describeRuleTypes, normalizeParams, CONDITION_OPS } from '../validation/ruleTypes.js';
import { STUDENT_FIELDS, COMPUTED_FIELDS, fullName } from '../validation/fields.js';
import { parseRule, evaluateStudent } from '../validation/engine.js';
import { validateStudents, loadEngineData, toEvalStudent, STUDENT_EVAL_INCLUDE } from '../validation/service.js';
import { idParam } from './helpers.js';

const router = Router();

const ruleSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{1,4}-\d{2,3}$/, 'Code must look like R-31.'),
  name: z.string().trim().min(3, 'Name is too short.').max(120),
  description: z.string().trim().max(500).optional().nullable(),
  category: z.enum(RULE_CATEGORIES),
  type: z.string().min(1, 'Choose a rule type.'),
  params: z.any().optional(),
  severity: z.enum(SEVERITIES),
  statusEffect: z.enum(STATUS_EFFECTS),
  messageTemplate: z.string().trim().min(5, 'Message is required.').max(500),
  guidanceTemplate: z.string().trim().min(5, 'Fix guidance is required.').max(500),
  enrollmentTypes: z.array(z.enum(ENROLLMENT_TYPES)).optional().default([]),
  enabled: z.boolean().optional().default(true),
  sortOrder: z.coerce.number().int().optional().default(0),
});

function toData(input) {
  let params;
  try {
    params = normalizeParams(input.type, input.params);
  } catch (err) {
    throw badRequest(err.message);
  }
  return {
    code: input.code,
    name: input.name,
    description: input.description || null,
    category: input.category,
    type: input.type,
    params: JSON.stringify(params),
    severity: input.severity,
    statusEffect: input.statusEffect,
    messageTemplate: input.messageTemplate,
    guidanceTemplate: input.guidanceTemplate,
    enrollmentTypes: JSON.stringify(input.enrollmentTypes || []),
    enabled: input.enabled,
    sortOrder: input.sortOrder,
  };
}

const serialize = (r, counts = {}) => ({ ...parseRule(r), openFlags: counts[r.code] || 0 });

const revalidateAll = (req, reason) =>
  validateStudents('ALL', { actorId: req.user.id, scope: 'RULE_CHANGE', reason, recordRun: true, email: false });

router.get('/meta', requireRole('ADMIN', 'REGISTRAR'), (req, res) => {
  res.json({
    types: describeRuleTypes(),
    fields: STUDENT_FIELDS,
    conditionFields: { ...STUDENT_FIELDS, ...COMPUTED_FIELDS },
    conditionOps: CONDITION_OPS,
    categories: RULE_CATEGORY_LABELS,
    severities: SEVERITIES,
    statusEffects: STATUS_EFFECT_LABELS,
    enrollmentTypes: ENROLLMENT_TYPES,
  });
});

router.get('/', requireRole('ADMIN', 'REGISTRAR'), async (req, res) => {
  const [rules, grouped] = await Promise.all([
    prisma.validationRule.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
    prisma.validationFlag.groupBy({ by: ['ruleCode'], where: { status: 'OPEN', student: { deletedAt: null } }, _count: { _all: true } }),
  ]);
  const counts = Object.fromEntries(grouped.map((g) => [g.ruleCode, g._count._all]));
  res.json(rules.map((r) => serialize(r, counts)));
});

/** Dry-runs a rule definition against all active records without saving anything. */
router.post('/preview', requireRole('ADMIN'), async (req, res) => {
  const input = ruleSchema.parse({ ...req.body, code: req.body?.code || 'R-00' });
  const data = toData(input);
  const rule = parseRule({ ...data, id: 0, code: input.code, enabled: true });
  const { ctx } = await loadEngineData(prisma, { extraRules: [rule] });
  const rows = await prisma.student.findMany({ where: { deletedAt: null }, include: STUDENT_EVAL_INCLUDE });
  const tally = { PASS: 0, FAIL: 0, UNKNOWN: 0, NA: 0, ERROR: 0 };
  const samples = [];
  for (const row of rows) {
    const { results } = evaluateStudent(toEvalStudent(row), [rule], ctx);
    const r = results[0];
    tally[r.outcome] = (tally[r.outcome] || 0) + 1;
    if (r.outcome === 'FAIL' && samples.length < 10) {
      samples.push({ studentNumber: row.studentNumber, name: fullName(row), message: r.findings[0]?.message, guidance: r.findings[0]?.guidance });
    }
    if (r.outcome === 'ERROR' && samples.length < 10) samples.push({ studentNumber: row.studentNumber, name: fullName(row), message: r.note });
  }
  res.json({ checked: rows.length, tally, samples });
});

router.post('/', requireRole('ADMIN'), async (req, res) => {
  const input = ruleSchema.parse(req.body || {});
  if (await prisma.validationRule.findUnique({ where: { code: input.code } })) throw conflict(`Rule code ${input.code} is already used.`);
  const rule = await prisma.validationRule.create({ data: toData(input) });
  await audit({
    userId: req.user.id,
    action: 'RULE_CREATE',
    entityType: 'ValidationRule',
    entityId: rule.id,
    summary: `Created validation rule ${rule.code} (${rule.name})`,
    details: { rule: parseRule(rule) },
    ip: clientIp(req),
  });
  const summary = await revalidateAll(req, `Rule ${rule.code} created`);
  res.status(201).json({ rule: serialize(rule), revalidated: summary.checked });
});

router.put('/:id', requireRole('ADMIN'), async (req, res) => {
  const id = idParam(req);
  const before = await prisma.validationRule.findUnique({ where: { id } });
  if (!before) throw notFound('Rule not found.');
  const input = ruleSchema.parse({ ...req.body, code: before.code });
  const after = await prisma.validationRule.update({ where: { id }, data: toData(input) });
  const changes = diffFields(before, after, {
    name: 'Name',
    description: 'Description',
    category: 'Category',
    type: 'Type',
    params: 'Parameters',
    severity: 'Severity',
    statusEffect: 'Status effect',
    messageTemplate: 'Message',
    guidanceTemplate: 'Guidance',
    enrollmentTypes: 'Enrollment types',
    enabled: 'Enabled',
    sortOrder: 'Order',
  });
  await audit({
    userId: req.user.id,
    action: 'RULE_UPDATE',
    entityType: 'ValidationRule',
    entityId: id,
    summary: `Updated validation rule ${after.code}: ${changes.map((c) => c.label).join(', ') || 'no changes'}`,
    details: { changes },
    ip: clientIp(req),
  });
  const summary = changes.length ? await revalidateAll(req, `Rule ${after.code} updated`) : { checked: 0 };
  res.json({ rule: serialize(after), revalidated: summary.checked });
});

router.patch('/:id/toggle', requireRole('ADMIN'), async (req, res) => {
  const id = idParam(req);
  const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body || {});
  const rule = await prisma.validationRule.update({ where: { id }, data: { enabled } });
  await audit({
    userId: req.user.id,
    action: enabled ? 'RULE_ENABLED' : 'RULE_DISABLED',
    entityType: 'ValidationRule',
    entityId: id,
    summary: `${enabled ? 'Enabled' : 'Disabled'} validation rule ${rule.code} (${rule.name})`,
    ip: clientIp(req),
  });
  const summary = await revalidateAll(req, `Rule ${rule.code} ${enabled ? 'enabled' : 'disabled'}`);
  res.json({ rule: serialize(rule), revalidated: summary.checked });
});

router.delete('/:id', requireRole('ADMIN'), async (req, res) => {
  const id = idParam(req);
  const rule = await prisma.validationRule.findUnique({ where: { id } });
  if (!rule) throw notFound('Rule not found.');
  const used = await prisma.validationFlag.count({ where: { ruleId: id } });
  if (used) throw conflict('This rule has flag history and cannot be deleted. Disable it instead to keep the audit trail.');
  await prisma.validationRule.delete({ where: { id } });
  await audit({
    userId: req.user.id,
    action: 'RULE_DELETE',
    entityType: 'ValidationRule',
    entityId: id,
    summary: `Deleted validation rule ${rule.code} (${rule.name})`,
    ip: clientIp(req),
  });
  res.json({ ok: true });
});

export default router;
