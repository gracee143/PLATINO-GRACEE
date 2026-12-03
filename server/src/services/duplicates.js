import { prisma as defaultPrisma } from '../db.js';
import { audit } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';
import { pairKey } from '../validation/engine.js';
import { validateStudents } from '../validation/service.js';
import { isBlank, fullName } from '../validation/fields.js';
import { serializeStudent, EDITABLE_FIELDS } from './students.js';
import { syncChecklist, loadChecklist, checklistProgress } from './checklist.js';

const parseDetail = (s) => {
  try {
    return JSON.parse(s || '{}');
  } catch {
    return {};
  }
};

/** Open duplicate-candidate pairs, built from open DUPLICATE flags. */
export async function listDuplicatePairs(db = defaultPrisma, { withChecklists = false } = {}) {
  const flags = await db.validationFlag.findMany({
    where: { status: 'OPEN', category: 'DUPLICATE', student: { deletedAt: null } },
    include: { rule: { select: { name: true } } },
    orderBy: { createdAt: 'asc' },
  });
  const pairs = new Map();
  for (const f of flags) {
    const other = parseDetail(f.detail).otherStudentId;
    if (!other) continue;
    const key = pairKey(f.studentId, other);
    if (!pairs.has(key)) {
      pairs.set(key, {
        key,
        aId: Math.min(f.studentId, other),
        bId: Math.max(f.studentId, other),
        rules: new Map(),
        detectedAt: f.createdAt,
      });
    }
    const p = pairs.get(key);
    p.rules.set(f.ruleCode, { code: f.ruleCode, name: f.rule?.name || f.ruleCode, severity: f.severity });
    if (f.createdAt < p.detectedAt) p.detectedAt = f.createdAt;
  }
  const ids = [...new Set([...pairs.values()].flatMap((p) => [p.aId, p.bId]))];
  const students = await db.student.findMany({ where: { id: { in: ids }, deletedAt: null }, include: { program: true, campus: true } });
  const byId = new Map(students.map((s) => [s.id, s]));
  const out = [];
  for (const p of pairs.values()) {
    const a = byId.get(p.aId);
    const b = byId.get(p.bId);
    if (!a || !b) continue;
    const item = {
      key: p.key,
      a: serializeStudent(a),
      b: serializeStudent(b),
      rules: [...p.rules.values()].sort((x, y) => x.code.localeCompare(y.code)),
      detectedAt: p.detectedAt,
    };
    if (withChecklists) {
      const [ca, cb] = await Promise.all([loadChecklist(a.id, db, { includeDocuments: false }), loadChecklist(b.id, db, { includeDocuments: false })]);
      item.a.progress = checklistProgress(ca);
      item.b.progress = checklistProgress(cb);
      item.a.hasAccount = !!a.userId;
      item.b.hasAccount = !!b.userId;
    }
    out.push(item);
  }
  return out.sort((x, y) => new Date(y.detectedAt) - new Date(x.detectedAt));
}

async function loadPair(aId, bId, db) {
  if (!Number.isInteger(aId) || !Number.isInteger(bId) || aId === bId) throw badRequest('Choose two different records.');
  const [a, b] = await Promise.all([db.student.findUnique({ where: { id: aId } }), db.student.findUnique({ where: { id: bId } })]);
  if (!a || a.deletedAt || !b || b.deletedAt) throw notFound('One of the records was not found or is archived.');
  return [a, b];
}

export async function markNotDuplicate(aId, bId, note, actor, ip, db = defaultPrisma) {
  const [a, b] = await loadPair(aId, bId, db);
  const lo = Math.min(aId, bId);
  const hi = Math.max(aId, bId);
  await db.duplicateReview.upsert({
    where: { studentAId_studentBId: { studentAId: lo, studentBId: hi } },
    create: { studentAId: lo, studentBId: hi, decision: 'NOT_DUPLICATE', note: note || null, decidedById: actor.id },
    update: { decision: 'NOT_DUPLICATE', note: note || null, decidedById: actor.id, decidedAt: new Date() },
  });
  const now = new Date();
  const who = `${actor.firstName} ${actor.lastName}`;
  for (const [self, other] of [
    [a, b],
    [b, a],
  ]) {
    const flags = await db.validationFlag.findMany({ where: { studentId: self.id, status: 'OPEN', category: 'DUPLICATE' } });
    for (const f of flags) {
      if (parseDetail(f.detail).otherStudentId !== other.id) continue;
      await db.validationFlag.update({
        where: { id: f.id },
        data: {
          status: 'RESOLVED',
          resolvedAt: now,
          resolvedById: actor.id,
          resolutionNote: `Reviewed by ${who}: not a duplicate of ${other.studentNumber}.${note ? ` ${note}` : ''}`,
        },
      });
    }
  }
  await audit(
    {
      userId: actor.id,
      action: 'DUPLICATE_NOT_DUPLICATE',
      entityType: 'Student',
      entityId: lo,
      summary: `Marked ${a.studentNumber} and ${b.studentNumber} as not duplicates`,
      details: { studentIds: [lo, hi], note },
      ip,
    },
    db,
  );
  await validateStudents([aId, bId], { actorId: actor.id, reason: 'Duplicate review: not a duplicate' }, db);
}

const STATUS_RANK = { PENDING: 0, REJECTED: 1, SUBMITTED: 2, VERIFIED: 3 };
const MERGE_FIELDS = EDITABLE_FIELDS.filter((f) => !['studentNumber', 'enrollmentType', 'enrollmentStatus'].includes(f));

/**
 * Merges the secondary record into the primary: fills the primary's empty fields, moves better
 * checklist items and all documents, relinks the portal account, then archives the secondary.
 */
export async function mergeStudents(primaryId, secondaryId, note, actor, ip, db = defaultPrisma) {
  const [p, s] = await loadPair(primaryId, secondaryId, db);
  const filled = [];
  const movedItems = [];
  const sDupFlags = await db.validationFlag.findMany({ where: { studentId: s.id, status: 'OPEN', category: 'DUPLICATE' }, select: { detail: true } });
  const counterparts = [...new Set(sDupFlags.map((f) => parseDetail(f.detail).otherStudentId).filter((x) => x && x !== p.id))];

  await db.$transaction(async (tx) => {
    const fill = {};
    for (const f of MERGE_FIELDS) {
      if (isBlank(p[f]) && !isBlank(s[f])) {
        fill[f] = s[f];
        filled.push(f);
      }
    }
    if (Object.keys(fill).length) await tx.student.update({ where: { id: p.id }, data: fill });

    const [pItems, sItems] = await Promise.all([
      tx.studentRequirement.findMany({ where: { studentId: p.id } }),
      tx.studentRequirement.findMany({ where: { studentId: s.id }, include: { requirement: true } }),
    ]);
    const pByReq = new Map(pItems.map((i) => [i.requirementId, i]));
    for (const si of sItems) {
      const pi = pByReq.get(si.requirementId);
      if (!pi) {
        await tx.studentRequirement.update({ where: { id: si.id }, data: { studentId: p.id } });
        await tx.document.updateMany({ where: { studentRequirementId: si.id }, data: { studentId: p.id } });
        movedItems.push(si.requirement.code);
        continue;
      }
      const better = STATUS_RANK[si.status] > STATUS_RANK[pi.status];
      if (better) {
        await tx.document.updateMany({ where: { studentRequirementId: pi.id }, data: { isCurrent: false } });
        await tx.studentRequirement.update({
          where: { id: pi.id },
          data: {
            status: si.status,
            rejectionReason: si.rejectionReason,
            submittedAt: si.submittedAt,
            verifiedAt: si.verifiedAt,
            verifiedById: si.verifiedById,
            remarks: si.remarks,
          },
        });
        movedItems.push(si.requirement.code);
      }
      await tx.document.updateMany({
        where: { studentRequirementId: si.id },
        data: better ? { studentRequirementId: pi.id, studentId: p.id } : { studentRequirementId: pi.id, studentId: p.id, isCurrent: false },
      });
    }

    if (s.userId && !p.userId) {
      await tx.student.update({ where: { id: s.id }, data: { userId: null } });
      await tx.student.update({ where: { id: p.id }, data: { userId: s.userId } });
    } else if (s.userId && p.userId) {
      await tx.user.update({ where: { id: s.userId }, data: { active: false, tokenVersion: { increment: 1 } } });
    }

    await tx.student.update({ where: { id: s.id }, data: { deletedAt: new Date(), mergedIntoId: p.id } });
    await tx.validationFlag.updateMany({
      where: { studentId: s.id, status: 'OPEN' },
      data: { status: 'RESOLVED', resolvedAt: new Date(), resolvedById: actor.id, resolutionNote: `Record merged into ${p.studentNumber}.` },
    });
    const lo = Math.min(p.id, s.id);
    const hi = Math.max(p.id, s.id);
    await tx.duplicateReview.upsert({
      where: { studentAId_studentBId: { studentAId: lo, studentBId: hi } },
      create: { studentAId: lo, studentBId: hi, decision: 'MERGED', note: note || null, decidedById: actor.id },
      update: { decision: 'MERGED', note: note || null, decidedById: actor.id, decidedAt: new Date() },
    });
  });

  await audit(
    {
      userId: actor.id,
      action: 'DUPLICATE_MERGE',
      entityType: 'Student',
      entityId: p.id,
      summary: `Merged ${s.studentNumber} (${fullName(s)}) into ${p.studentNumber}`,
      details: { primaryId: p.id, secondaryId: s.id, filledFields: filled, movedRequirements: movedItems, note },
      ip,
    },
    db,
  );
  await syncChecklist(p.id, db);
  await validateStudents([p.id, ...counterparts], { actorId: actor.id, reason: `Merged with ${s.studentNumber}` }, db);
  return { primaryId: p.id, secondaryId: s.id, filledFields: filled, movedRequirements: movedItems };
}
