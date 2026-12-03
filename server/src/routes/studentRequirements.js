import fs from 'node:fs';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { uploadDocument, assertFileSignature } from '../middleware/upload.js';
import { audit, clientIp } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';
import { notifyStudent } from '../lib/notify.js';
import { validateStudents } from '../validation/service.js';
import { idParam } from './helpers.js';

const router = Router();
router.use(requireRole('ADMIN', 'REGISTRAR'));

/** Review queue: submitted documents waiting for verification, oldest first. Supports optional filters. */
router.get('/queue', async (req, res) => {
  const q = req.query;
  const studentWhere = { deletedAt: null };
  if (Number(q.programId)) studentWhere.programId = Number(q.programId);
  if (Number(q.campusId)) studentWhere.campusId = Number(q.campusId);
  const where = { status: 'SUBMITTED', student: studentWhere, requirement: { active: true } };
  if (Number(q.requirementId)) where.requirementId = Number(q.requirementId);
  const s = typeof q.search === 'string' ? q.search.trim() : '';
  if (s) {
    where.OR = [
      { student: { ...studentWhere, studentNumber: { contains: s, mode: 'insensitive' } } },
      { student: { ...studentWhere, lastName: { contains: s, mode: 'insensitive' } } },
      { student: { ...studentWhere, firstName: { contains: s, mode: 'insensitive' } } },
      { requirement: { name: { contains: s, mode: 'insensitive' } } },
    ];
  }
  const [total, items] = await Promise.all([
    prisma.studentRequirement.count({ where }),
    prisma.studentRequirement.findMany({
      where,
      orderBy: { submittedAt: q.order === 'newest' ? 'desc' : 'asc' },
      take: 200,
      include: {
        requirement: true,
        student: { include: { program: true, campus: true } },
        documents: { where: { isCurrent: true }, take: 1, include: { uploadedBy: { select: { firstName: true, lastName: true, role: true } } } },
      },
    }),
  ]);
  res.setHeader('X-Total-Count', String(total));
  res.json(
    items.map((i) => ({
      id: i.id,
      requirement: { code: i.requirement.code, name: i.requirement.name, isRequired: i.requirement.isRequired, description: i.requirement.description },
      submittedAt: i.submittedAt,
      student: {
        id: i.student.id,
        studentNumber: i.student.studentNumber,
        name: [i.student.firstName, i.student.lastName].filter(Boolean).join(' ') || '(no name)',
        program: i.student.program?.code || null,
        yearLevel: i.student.yearLevel,
        campus: i.student.campus?.name || null,
        recordStatus: i.student.recordStatus,
      },
      document: i.documents[0]
        ? {
            id: i.documents[0].id,
            originalName: i.documents[0].originalName,
            mimeType: i.documents[0].mimeType,
            size: i.documents[0].size,
            uploadedAt: i.documents[0].uploadedAt,
            uploadedBy: i.documents[0].uploadedBy ? `${i.documents[0].uploadedBy.firstName} ${i.documents[0].uploadedBy.lastName}` : null,
          }
        : null,
    })),
  );
});

async function loadItem(id) {
  const item = await prisma.studentRequirement.findUnique({
    where: { id },
    include: { requirement: true, student: { select: { id: true, studentNumber: true, deletedAt: true } } },
  });
  if (!item || item.student.deletedAt) throw notFound('Checklist item not found.');
  return item;
}

/** Stores an uploaded file as the current document of a checklist item. Shared with the student portal. */
export async function saveDocument(item, file, user) {
  await prisma.document.updateMany({ where: { studentRequirementId: item.id, isCurrent: true }, data: { isCurrent: false } });
  return prisma.document.create({
    data: {
      studentId: item.studentId,
      studentRequirementId: item.id,
      originalName: file.originalname.replace(/[^\w.\- ()]/g, '_').slice(0, 150),
      storedName: file.filename,
      mimeType: file.mimetype,
      size: file.size,
      uploadedById: user.id,
    },
  });
}

router.post('/:id/documents', uploadDocument, async (req, res) => {
  const id = idParam(req);
  const markVerified = req.body?.verify === 'true';
  let item;
  let doc;
  try {
    item = await loadItem(id);
    assertFileSignature(req.file);
    doc = await saveDocument(item, req.file, req.user);
    await prisma.studentRequirement.update({
      where: { id },
      data: markVerified
        ? { status: 'VERIFIED', submittedAt: new Date(), verifiedAt: new Date(), verifiedById: req.user.id, rejectionReason: null }
        : { status: 'SUBMITTED', submittedAt: new Date(), verifiedAt: null, verifiedById: null, rejectionReason: null },
    });
  } catch (err) {
    if (req.file) fs.rmSync(req.file.path, { force: true });
    throw err;
  }
  await audit({
    userId: req.user.id,
    action: 'DOCUMENT_UPLOAD',
    entityType: 'Student',
    entityId: item.studentId,
    summary: `Uploaded ${item.requirement.name} for ${item.student.studentNumber}${markVerified ? ' (verified)' : ''}`,
    details: { documentId: doc.id, requirement: item.requirement.code },
    ip: clientIp(req),
  });
  await validateStudents([item.studentId], { actorId: req.user.id, reason: `Document uploaded: ${item.requirement.name}` });
  res.status(201).json({ ok: true, documentId: doc.id });
});

router.post('/:id/verify', async (req, res) => {
  const id = idParam(req);
  const { remarks } = z.object({ remarks: z.string().trim().max(300).optional().nullable() }).parse(req.body || {});
  const item = await loadItem(id);
  const docs = await prisma.document.count({ where: { studentRequirementId: id, isCurrent: true } });
  if (!docs && !remarks) {
    throw badRequest('No document has been uploaded. Add a remark (e.g. "Original presented at the Registrar’s Office") to verify without an upload.');
  }
  await prisma.studentRequirement.update({
    where: { id },
    data: { status: 'VERIFIED', verifiedAt: new Date(), verifiedById: req.user.id, rejectionReason: null, remarks: remarks || item.remarks, submittedAt: item.submittedAt || new Date() },
  });
  await audit({
    userId: req.user.id,
    action: 'REQUIREMENT_VERIFIED',
    entityType: 'Student',
    entityId: item.studentId,
    summary: `Verified ${item.requirement.name} of ${item.student.studentNumber}`,
    details: { requirement: item.requirement.code, remarks },
    ip: clientIp(req),
  });
  await notifyStudent(
    item.studentId,
    { type: 'SUCCESS', title: `Requirement verified: ${item.requirement.name}`, message: `Your ${item.requirement.name} has been verified by the Registrar’s Office.`, link: '/portal' },
    { email: true },
  );
  await validateStudents([item.studentId], { actorId: req.user.id, reason: `Requirement verified: ${item.requirement.name}` });
  res.json({ ok: true });
});

router.post('/:id/reject', async (req, res) => {
  const id = idParam(req);
  const { reason } = z.object({ reason: z.string().trim().min(5, 'Give a reason of at least 5 characters so the student knows what to fix.').max(300) }).parse(req.body || {});
  const item = await loadItem(id);
  await prisma.studentRequirement.update({
    where: { id },
    data: { status: 'REJECTED', rejectionReason: reason, verifiedAt: null, verifiedById: null },
  });
  await audit({
    userId: req.user.id,
    action: 'REQUIREMENT_REJECTED',
    entityType: 'Student',
    entityId: item.studentId,
    summary: `Rejected ${item.requirement.name} of ${item.student.studentNumber}`,
    details: { requirement: item.requirement.code, reason },
    ip: clientIp(req),
  });
  await notifyStudent(
    item.studentId,
    {
      type: 'DANGER',
      title: `Requirement rejected: ${item.requirement.name}`,
      message: `Your ${item.requirement.name} was not accepted. Reason: ${reason}. Please upload a corrected copy through your portal.`,
      link: '/portal',
    },
    { email: true },
  );
  await validateStudents([item.studentId], { actorId: req.user.id, reason: `Requirement rejected: ${item.requirement.name}` });
  res.json({ ok: true });
});

router.post('/:id/reset', async (req, res) => {
  const id = idParam(req);
  const item = await loadItem(id);
  const hasDoc = await prisma.document.count({ where: { studentRequirementId: id, isCurrent: true } });
  await prisma.studentRequirement.update({
    where: { id },
    data: { status: hasDoc ? 'SUBMITTED' : 'PENDING', verifiedAt: null, verifiedById: null, rejectionReason: null },
  });
  await audit({
    userId: req.user.id,
    action: 'REQUIREMENT_RESET',
    entityType: 'Student',
    entityId: item.studentId,
    summary: `Reset verification of ${item.requirement.name} of ${item.student.studentNumber}`,
    ip: clientIp(req),
  });
  await validateStudents([item.studentId], { actorId: req.user.id, reason: `Requirement reset: ${item.requirement.name}` });
  res.json({ ok: true });
});

export default router;
