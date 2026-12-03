import { prisma as defaultPrisma } from '../db.js';
import { parseRequirement } from '../validation/engine.js';
import { applicableRequirements } from '../validation/ruleTypes.js';

async function activeRequirements(db) {
  return (await db.requirement.findMany({ where: { active: true } })).map(parseRequirement);
}

/**
 * Makes sure the student's checklist contains every applicable requirement from the catalogue.
 * Pending items that no longer apply (e.g. enrollment type changed) and have no documents are removed.
 */
export async function syncChecklist(studentId, db = defaultPrisma, preloaded) {
  const reqs = preloaded || (await activeRequirements(db));
  const student = await db.student.findUnique({
    where: { id: studentId },
    select: { id: true, enrollmentType: true, programId: true },
  });
  if (!student) return;
  const applicable = applicableRequirements(reqs, student);
  const items = await db.studentRequirement.findMany({
    where: { studentId },
    select: { id: true, requirementId: true, status: true, _count: { select: { documents: true } } },
  });
  const have = new Set(items.map((i) => i.requirementId));
  const toCreate = applicable.filter((r) => !have.has(r.id));
  if (toCreate.length) {
    await db.studentRequirement.createMany({
      data: toCreate.map((r) => ({ studentId, requirementId: r.id, status: 'PENDING' })),
    });
  }
  const applicableIds = new Set(applicable.map((r) => r.id));
  const stale = items.filter((i) => !applicableIds.has(i.requirementId) && i.status === 'PENDING' && i._count.documents === 0);
  if (stale.length) {
    await db.studentRequirement.deleteMany({ where: { id: { in: stale.map((i) => i.id) } } });
  }
}

export async function syncAllChecklists(db = defaultPrisma) {
  const reqs = await activeRequirements(db);
  const students = await db.student.findMany({ where: { deletedAt: null }, select: { id: true } });
  for (const s of students) await syncChecklist(s.id, db, reqs);
  return students.length;
}

/** Checklist with requirement details and current documents, annotated with applicability. */
export async function loadChecklist(studentId, db = defaultPrisma, { includeDocuments = true } = {}) {
  const student = await db.student.findUnique({ where: { id: studentId }, select: { enrollmentType: true, programId: true } });
  const all = (await db.requirement.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] })).map(parseRequirement);
  const applicableIds = new Set(applicableRequirements(all, student || {}).map((r) => r.id));
  const items = await db.studentRequirement.findMany({
    where: { studentId },
    include: {
      requirement: true,
      verifiedBy: { select: { firstName: true, lastName: true } },
      documents: includeDocuments
        ? {
            orderBy: { uploadedAt: 'desc' },
            select: { id: true, originalName: true, mimeType: true, size: true, isCurrent: true, uploadedAt: true, uploadedBy: { select: { firstName: true, lastName: true, role: true } } },
          }
        : false,
    },
  });
  return items
    .map((i) => ({
      id: i.id,
      requirementId: i.requirementId,
      code: i.requirement.code,
      name: i.requirement.name,
      description: i.requirement.description,
      isRequired: i.requirement.isRequired,
      sortOrder: i.requirement.sortOrder,
      applicable: applicableIds.has(i.requirementId) && i.requirement.active,
      status: i.status,
      rejectionReason: i.rejectionReason,
      remarks: i.remarks,
      submittedAt: i.submittedAt,
      verifiedAt: i.verifiedAt,
      verifiedBy: i.verifiedBy ? `${i.verifiedBy.firstName} ${i.verifiedBy.lastName}` : null,
      documents: includeDocuments
        ? i.documents.map((d) => ({
            id: d.id,
            originalName: d.originalName,
            mimeType: d.mimeType,
            size: d.size,
            isCurrent: d.isCurrent,
            uploadedAt: d.uploadedAt,
            uploadedBy: d.uploadedBy ? `${d.uploadedBy.firstName} ${d.uploadedBy.lastName}` : null,
            uploadedByRole: d.uploadedBy?.role || null,
          }))
        : undefined,
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
}

export function checklistProgress(items) {
  const required = items.filter((i) => i.applicable && i.isRequired);
  return {
    requiredTotal: required.length,
    requiredVerified: required.filter((i) => i.status === 'VERIFIED').length,
    requiredSubmitted: required.filter((i) => i.status === 'SUBMITTED').length,
    requiredPending: required.filter((i) => i.status === 'PENDING').length,
    requiredRejected: required.filter((i) => i.status === 'REJECTED').length,
    optionalTotal: items.filter((i) => i.applicable && !i.isRequired).length,
    optionalDone: items.filter((i) => i.applicable && !i.isRequired && ['SUBMITTED', 'VERIFIED'].includes(i.status)).length,
  };
}
