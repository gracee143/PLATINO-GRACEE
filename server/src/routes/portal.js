import fs from 'node:fs';
import { Router } from 'express';
import { prisma } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { uploadDocument, assertFileSignature } from '../middleware/upload.js';
import { audit, clientIp } from '../lib/audit.js';
import { badRequest, notFound, forbidden } from '../lib/errors.js';
import { notifyRegistrars } from '../lib/notify.js';
import { RECORD_STATUS_LABELS } from '../lib/constants.js';
import { serializeStudent } from '../services/students.js';
import { loadChecklist, checklistProgress } from '../services/checklist.js';
import { validateStudents, publicMessage, publicGuidance } from '../validation/service.js';
import { saveDocument } from './studentRequirements.js';
import { idParam } from './helpers.js';

const router = Router();
router.use(requireRole('STUDENT'));

async function ownStudent(req) {
  const s = await prisma.student.findFirst({ where: { userId: req.user.id, deletedAt: null }, include: { program: true, campus: true } });
  if (!s) throw notFound('No student record is linked to your account. Please contact the Office of the University Registrar.');
  return s;
}

router.get('/me', async (req, res) => {
  const s = await ownStudent(req);
  const [checklist, flags, history] = await Promise.all([
    loadChecklist(s.id),
    prisma.validationFlag.findMany({ where: { studentId: s.id, status: 'OPEN' }, orderBy: [{ statusEffect: 'asc' }, { ruleCode: 'asc' }] }),
    prisma.statusHistory.findMany({ where: { studentId: s.id, kind: 'RECORD' }, orderBy: { changedAt: 'desc' }, take: 10 }),
  ]);
  const student = serializeStudent(s);
  delete student.userId;
  delete student.mergedIntoId;
  delete student.deletedAt;
  res.json({
    student,
    checklist,
    progress: checklistProgress(checklist),
    issues: flags
      .filter((f) => f.statusEffect !== 'ADVISORY')
      .map((f) => ({
        id: f.id,
        ruleCode: f.ruleCode,
        category: f.category,
        statusEffect: f.statusEffect,
        message: publicMessage(f),
        guidance: publicGuidance(f),
        createdAt: f.createdAt,
      })),
    advisories: flags.filter((f) => f.statusEffect === 'ADVISORY').map((f) => ({ id: f.id, ruleCode: f.ruleCode, message: f.message })),
    statusHistory: history.map((h) => ({ id: h.id, to: h.toStatus, toLabel: RECORD_STATUS_LABELS[h.toStatus], changedAt: h.changedAt })),
  });
});

router.post('/requirements/:id/upload', uploadDocument, async (req, res) => {
  const id = idParam(req);
  let item;
  let s;
  let doc;
  try {
    s = await ownStudent(req);
    item = await prisma.studentRequirement.findUnique({ where: { id }, include: { requirement: true } });
    if (!item || item.studentId !== s.id) throw forbidden('You can only upload documents to your own checklist.');
    if (!item.requirement.active) throw badRequest('This requirement is no longer active.');
    if (item.status === 'VERIFIED') throw badRequest('This requirement is already verified. Contact the Registrar’s Office if it needs to be replaced.');
    assertFileSignature(req.file);
    doc = await saveDocument(item, req.file, req.user);
    await prisma.studentRequirement.update({
      where: { id },
      data: { status: 'SUBMITTED', submittedAt: new Date(), rejectionReason: null, verifiedAt: null, verifiedById: null },
    });
  } catch (err) {
    if (req.file) fs.rmSync(req.file.path, { force: true });
    throw err;
  }
  await audit({
    userId: req.user.id,
    action: 'DOCUMENT_UPLOAD',
    entityType: 'Student',
    entityId: s.id,
    summary: `Student uploaded ${item.requirement.name} (${s.studentNumber})`,
    details: { documentId: doc.id, requirement: item.requirement.code },
    ip: clientIp(req),
  });
  await notifyRegistrars({
    type: 'INFO',
    title: `New document for verification: ${s.studentNumber}`,
    message: `${s.firstName || ''} ${s.lastName || ''} (${s.studentNumber}) uploaded ${item.requirement.name}. Please review and verify it.`,
    link: `/students/${s.id}?tab=requirements`,
  });
  await validateStudents([s.id], { actorId: req.user.id, reason: `Student uploaded ${item.requirement.name}` });
  res.status(201).json({ ok: true, documentId: doc.id });
});

export default router;
