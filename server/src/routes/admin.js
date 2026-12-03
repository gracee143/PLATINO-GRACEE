import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { requireRole, publicUser } from '../middleware/auth.js';
import { uploadBackup } from '../middleware/upload.js';
import { audit, clientIp, diffFields } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { ROLES } from '../lib/constants.js';
import { rowsToCsv } from '../lib/csv.js';
import { formatDateTime, isValidIsoDate } from '../lib/dates.js';
import { hashPassword, generateTempPassword, passwordPolicyError } from '../lib/password.js';
import { createJsonBackup, restoreJsonBackup, createSqlDump } from '../lib/backup.js';
import { getSettings, saveSettings } from '../services/settings.js';
import { validateStudents } from '../validation/service.js';
import { fullName } from '../validation/fields.js';
import { idParam, pageParams, userName } from './helpers.js';

const router = Router();
router.use(requireRole('ADMIN'));

// ------------------------------------------------------------------ users

const assignmentSchema = z.array(z.object({ programId: z.coerce.number().int().positive(), section: z.string().trim().max(20).optional().nullable() })).default([]);

const userSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(200),
  firstName: z.string().trim().min(1, 'First name is required.').max(80),
  lastName: z.string().trim().min(1, 'Last name is required.').max(80),
  role: z.enum(Object.values(ROLES)),
  password: z.string().max(128).optional().nullable(),
  studentId: z.coerce.number().int().positive().optional().nullable(),
  assignments: assignmentSchema,
});

const USER_RELATIONS_INCLUDE = {
  student: { select: { id: true, studentNumber: true, firstName: true, lastName: true, deletedAt: true } },
  facultyAssignments: { include: { program: { select: { code: true } } } },
};

function formatUser(u, student, assignments) {
  return {
    ...publicUser(u),
    failedLoginAttempts: u.failedLoginAttempts,
    lockedUntil: u.lockedUntil,
    locked: !!(u.lockedUntil && u.lockedUntil > new Date()),
    createdAt: u.createdAt,
    student: student || null,
    assignments: (assignments || []).map((a) => ({ programId: a.programId, program: a.program.code, section: a.section })),
  };
}

async function serializeUser(u) {
  if ('student' in u && 'facultyAssignments' in u) {
    return formatUser(u, u.student, u.facultyAssignments);
  }
  const [student, assignments] = await Promise.all([
    prisma.student.findFirst({ where: { userId: u.id }, select: { id: true, studentNumber: true, firstName: true, lastName: true, deletedAt: true } }),
    prisma.facultyAssignment.findMany({ where: { userId: u.id }, include: { program: { select: { code: true } } } }),
  ]);
  return formatUser(u, student, assignments);
}

async function linkStudent(userId, studentId, tx = prisma) {
  await tx.student.updateMany({ where: { userId }, data: { userId: null } });
  if (!studentId) return;
  const s = await tx.student.findUnique({ where: { id: studentId } });
  if (!s || s.deletedAt) throw badRequest('Selected student record does not exist.');
  if (s.userId && s.userId !== userId) throw conflict(`Student record ${s.studentNumber} is already linked to another account.`);
  await tx.student.update({ where: { id: studentId }, data: { userId } });
}

async function setAssignments(userId, assignments, tx = prisma) {
  await tx.facultyAssignment.deleteMany({ where: { userId } });
  if (assignments.length) {
    const unique = [];
    const seen = new Set();
    for (const a of assignments) {
      const sec = a.section || null;
      const key = `${a.programId}|${sec ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push({ programId: a.programId, section: sec });
    }
    const programIds = [...new Set(unique.map((a) => a.programId))];
    const found = await tx.program.count({ where: { id: { in: programIds } } });
    if (found !== programIds.length) throw badRequest('One or more selected programs do not exist.');
    await tx.facultyAssignment.createMany({ data: unique.map((a) => ({ userId, programId: a.programId, section: a.section })) });
  }
}

router.get('/users', async (req, res) => {
  const where = {};
  if (req.query.role) where.role = String(req.query.role);
  if (req.query.status === 'active') where.active = true;
  if (req.query.status === 'inactive') where.active = false;
  const s = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  if (s) where.OR = [{ email: { contains: s, mode: 'insensitive' } }, { firstName: { contains: s, mode: 'insensitive' } }, { lastName: { contains: s, mode: 'insensitive' } }];
  const { page, pageSize, skip, take } = pageParams(req.query, 20);
  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({ where, skip, take, orderBy: [{ role: 'asc' }, { lastName: 'asc' }], include: USER_RELATIONS_INCLUDE }),
  ]);
  res.json({
    total,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
    items: users.map((u) => formatUser(u, u.student, u.facultyAssignments)),
  });
});

router.get('/users/unlinked-students', async (req, res) => {
  const s = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const rows = await prisma.student.findMany({
    where: {
      userId: null,
      deletedAt: null,
      ...(s ? { OR: [{ studentNumber: { contains: s, mode: 'insensitive' } }, { lastName: { contains: s, mode: 'insensitive' } }, { firstName: { contains: s, mode: 'insensitive' } }] } : {}),
    },
    orderBy: [{ lastName: 'asc' }],
    take: 25,
    select: { id: true, studentNumber: true, firstName: true, lastName: true, middleName: true, suffix: true, email: true },
  });
  res.json(rows.map((r) => ({ id: r.id, studentNumber: r.studentNumber, name: fullName(r), email: r.email })));
});

router.post('/users', async (req, res) => {
  const input = userSchema.parse(req.body || {});
  if (await prisma.user.findUnique({ where: { email: input.email } })) throw conflict('An account with this email already exists.');
  if (input.role === 'STUDENT' && !input.studentId) throw badRequest('Choose the student record to link to this portal account.');
  let tempPassword = null;
  let password = input.password;
  if (password) {
    const err = passwordPolicyError(password);
    if (err) throw badRequest(err);
  } else {
    tempPassword = generateTempPassword();
    password = tempPassword;
  }
  const user = await prisma.$transaction(async (tx) => {
    const u = await tx.user.create({
      data: {
        email: input.email,
        firstName: input.firstName,
        lastName: input.lastName,
        role: input.role,
        passwordHash: await hashPassword(password),
        mustChangePassword: true,
      },
    });
    if (input.role === 'STUDENT') await linkStudent(u.id, input.studentId, tx);
    if (input.role === 'FACULTY') await setAssignments(u.id, input.assignments, tx);
    return u;
  });
  await audit({
    userId: req.user.id,
    action: 'USER_CREATE',
    entityType: 'User',
    entityId: user.id,
    summary: `Created ${input.role} account ${user.email}`,
    ip: clientIp(req),
  });
  res.status(201).json({ user: await serializeUser(user), tempPassword });
});

router.put('/users/:id', async (req, res) => {
  const id = idParam(req);
  const before = await prisma.user.findUnique({ where: { id } });
  if (!before) throw notFound('User not found.');
  const input = userSchema.omit({ password: true }).parse(req.body || {});
  if (id === req.user.id && input.role !== before.role) throw badRequest('You cannot change your own role.');
  if (input.email !== before.email && (await prisma.user.findUnique({ where: { email: input.email } }))) {
    throw conflict('Another account already uses this email.');
  }
  if (input.role === 'STUDENT' && !input.studentId) throw badRequest('Choose the student record to link to this portal account.');
  const after = await prisma.$transaction(async (tx) => {
    const u = await tx.user.update({
      where: { id },
      data: {
        email: input.email,
        firstName: input.firstName,
        lastName: input.lastName,
        role: input.role,
        ...(input.role !== before.role ? { tokenVersion: { increment: 1 } } : {}),
      },
    });
    await linkStudent(id, input.role === 'STUDENT' ? input.studentId : null, tx);
    await setAssignments(id, input.role === 'FACULTY' ? input.assignments : [], tx);
    return u;
  });
  const changes = diffFields(before, after, { email: 'Email', firstName: 'First name', lastName: 'Last name', role: 'Role' });
  await audit({
    userId: req.user.id,
    action: 'USER_UPDATE',
    entityType: 'User',
    entityId: id,
    summary: `Updated account ${after.email}${changes.length ? `: ${changes.map((c) => c.label).join(', ')}` : ''}`,
    details: { changes, studentId: input.studentId ?? null, assignments: input.assignments },
    ip: clientIp(req),
  });
  res.json({ user: await serializeUser(after) });
});

router.patch('/users/:id/active', async (req, res) => {
  const id = idParam(req);
  const { active } = z.object({ active: z.boolean() }).parse(req.body || {});
  if (id === req.user.id && !active) throw badRequest('You cannot deactivate your own account.');
  const u = await prisma.user.update({ where: { id }, data: { active, ...(active ? {} : { tokenVersion: { increment: 1 } }) } });
  await audit({
    userId: req.user.id,
    action: active ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
    entityType: 'User',
    entityId: id,
    summary: `${active ? 'Activated' : 'Deactivated'} account ${u.email}`,
    ip: clientIp(req),
  });
  res.json({ user: await serializeUser(u) });
});

router.post('/users/:id/reset-password', async (req, res) => {
  const id = idParam(req);
  if (id === req.user.id) throw badRequest('Use My Account to change your own password.');
  const tempPassword = generateTempPassword();
  const u = await prisma.user.update({
    where: { id },
    data: {
      passwordHash: await hashPassword(tempPassword),
      mustChangePassword: true,
      tokenVersion: { increment: 1 },
      failedLoginAttempts: 0,
      lockedUntil: null,
    },
  });
  await audit({ userId: req.user.id, action: 'PASSWORD_RESET', entityType: 'User', entityId: id, summary: `Reset password of ${u.email}`, ip: clientIp(req) });
  res.json({ tempPassword });
});

router.post('/users/:id/unlock', async (req, res) => {
  const id = idParam(req);
  const u = await prisma.user.update({ where: { id }, data: { failedLoginAttempts: 0, lockedUntil: null } });
  await audit({ userId: req.user.id, action: 'USER_UNLOCKED', entityType: 'User', entityId: id, summary: `Unlocked account ${u.email}`, ip: clientIp(req) });
  res.json({ user: await serializeUser(u) });
});

// ------------------------------------------------------------------ audit log

function buildAuditWhere(q) {
  const where = {};
  if (q.action) where.action = String(q.action);
  if (q.entityType) where.entityType = String(q.entityType);
  if (Number.isInteger(Number(q.userId)) && Number(q.userId) > 0) where.userId = Number(q.userId);
  if (q.search) where.summary = { contains: String(q.search).trim(), mode: 'insensitive' };
  if (q.from || q.to) {
    where.createdAt = {};
    if (q.from) {
      const raw = String(q.from);
      if (!isValidIsoDate(raw)) throw badRequest('Invalid "from" date. Use YYYY-MM-DD.');
      where.createdAt.gte = new Date(`${raw}T00:00:00+08:00`);
    }
    if (q.to) {
      const raw = String(q.to);
      if (!isValidIsoDate(raw)) throw badRequest('Invalid "to" date. Use YYYY-MM-DD.');
      where.createdAt.lte = new Date(`${raw}T23:59:59.999+08:00`);
    }
    if (where.createdAt.gte && where.createdAt.lte && where.createdAt.gte > where.createdAt.lte) {
      throw badRequest('"From" date cannot be after "To" date.');
    }
  }
  return where;
}

function safeJsonParse(s) {
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

router.get('/audit', async (req, res) => {
  const q = req.query;
  const where = buildAuditWhere(q);
  const { page, pageSize, skip, take } = pageParams(q, 30);
  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, skip, take, orderBy: { createdAt: 'desc' }, include: { user: { select: { firstName: true, lastName: true, role: true, email: true } } } }),
  ]);
  res.json({
    total,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
    items: rows.map((l) => ({
      id: l.id,
      action: l.action,
      entityType: l.entityType,
      entityId: l.entityId,
      summary: l.summary,
      details: safeJsonParse(l.details),
      ip: l.ip,
      user: userName(l.user) || 'System / anonymous',
      role: l.user?.role || null,
      createdAt: l.createdAt,
    })),
  });
});

router.get('/audit/export', async (req, res) => {
  const where = buildAuditWhere(req.query);
  const rows = await prisma.auditLog.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 10000,
    include: { user: { select: { firstName: true, lastName: true, role: true, email: true } } },
  });
  const cols = [
    { key: 'when', label: 'Timestamp' },
    { key: 'user', label: 'User' },
    { key: 'role', label: 'Role' },
    { key: 'action', label: 'Action' },
    { key: 'entityType', label: 'Entity' },
    { key: 'entityId', label: 'Entity ID' },
    { key: 'summary', label: 'Description' },
    { key: 'ip', label: 'IP Address' },
  ];
  const csv = rowsToCsv(
    cols,
    rows.map((l) => ({
      when: formatDateTime(l.createdAt),
      user: userName(l.user) || 'System / anonymous',
      role: l.user?.role || '',
      action: l.action,
      entityType: l.entityType || '',
      entityId: l.entityId ?? '',
      summary: l.summary,
      ip: l.ip || '',
    })),
  );
  await audit({
    userId: req.user.id,
    action: 'AUDIT_EXPORT',
    entityType: 'AuditLog',
    summary: `Exported ${rows.length} audit log entry(ies) to CSV`,
    ip: clientIp(req),
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="chmsu-audit-log-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
});

router.get('/audit/actions', async (req, res) => {
  const g = await prisma.auditLog.groupBy({ by: ['action'], _count: { _all: true }, orderBy: { action: 'asc' } });
  res.json(g.map((x) => ({ action: x.action, count: x._count._all })));
});

// ------------------------------------------------------------------ settings, campuses, programs

router.get('/settings', async (req, res) => res.json(await getSettings()));

router.put('/settings', async (req, res) => {
  const input = z
    .object({
      institutionName: z.string().trim().min(3).max(150),
      institutionShortName: z.string().trim().min(2).max(20),
      institutionAddress: z.string().trim().min(3).max(200),
      registrarOffice: z.string().trim().min(3).max(150),
      activeAcademicYear: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{4}$/, 'Use the format YYYY-YYYY.')
        .refine((v) => Number(v.slice(5)) === Number(v.slice(0, 4)) + 1, 'Years must be consecutive, e.g. 2026-2027.'),
      activeSemester: z.enum(['1st Semester', '2nd Semester', 'Summer']),
      privacyNotice: z.string().trim().min(50, 'The privacy notice is too short.').max(10000),
    })
    .parse(req.body || {});
  const before = await getSettings();
  const after = await saveSettings(input);
  const changes = diffFields(before, after, {
    institutionName: 'Institution name',
    institutionShortName: 'Short name',
    institutionAddress: 'Address',
    registrarOffice: 'Registrar office',
    activeAcademicYear: 'Active academic year',
    activeSemester: 'Active semester',
    privacyNotice: 'Privacy notice',
  }).map((c) => (c.field === 'privacyNotice' ? { ...c, from: '(previous text)', to: '(updated text)' } : c));
  await audit({ userId: req.user.id, action: 'SETTINGS_UPDATE', entityType: 'Setting', summary: `Updated settings: ${changes.map((c) => c.label).join(', ') || 'no changes'}`, details: { changes }, ip: clientIp(req) });
  res.json(after);
});

const campusSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,10}$/, 'Code: 2-10 letters/numbers.'),
  name: z.string().trim().min(2).max(80),
  location: z.string().trim().max(150).optional().nullable(),
  active: z.boolean().default(true),
});

router.post('/campuses', async (req, res) => {
  const input = campusSchema.parse(req.body || {});
  const clash = await prisma.campus.findFirst({ where: { OR: [{ code: input.code }, { name: input.name }] } });
  if (clash) throw conflict(clash.code === input.code ? `Campus code ${input.code} already exists.` : `Campus "${input.name}" already exists.`);
  const c = await prisma.campus.create({ data: input });
  await audit({ userId: req.user.id, action: 'CAMPUS_CREATE', entityType: 'Campus', entityId: c.id, summary: `Added campus ${c.name}`, ip: clientIp(req) });
  res.status(201).json(c);
});

router.put('/campuses/:id', async (req, res) => {
  const id = idParam(req);
  const input = campusSchema.parse(req.body || {});
  const clash = await prisma.campus.findFirst({ where: { id: { not: id }, OR: [{ code: input.code }, { name: input.name }] } });
  if (clash) throw conflict(clash.code === input.code ? `Campus code ${input.code} is already used by another campus.` : `Campus "${input.name}" already exists.`);
  const c = await prisma.campus.update({ where: { id }, data: input });
  await audit({ userId: req.user.id, action: 'CAMPUS_UPDATE', entityType: 'Campus', entityId: id, summary: `Updated campus ${c.name}`, ip: clientIp(req) });
  res.json(c);
});

const programSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,15}$/, 'Code: 2-15 letters/numbers.'),
  name: z.string().trim().min(3).max(150),
  college: z.string().trim().max(150).optional().nullable(),
  durationYears: z.coerce.number().int().min(1).max(8),
  active: z.boolean().default(true),
  campusIds: z.array(z.coerce.number().int().positive()).default([]),
});

async function saveProgram(id, input, req) {
  const { campusIds, ...data } = input;
  const uniqueCampusIds = [...new Set(campusIds)];
  const p = await prisma.$transaction(async (tx) => {
    if (uniqueCampusIds.length) {
      const found = await tx.campus.count({ where: { id: { in: uniqueCampusIds } } });
      if (found !== uniqueCampusIds.length) throw badRequest('One or more selected campuses do not exist.');
    }
    const prog = id ? await tx.program.update({ where: { id }, data }) : await tx.program.create({ data });
    await tx.programOffering.deleteMany({ where: { programId: prog.id } });
    if (uniqueCampusIds.length) {
      await tx.programOffering.createMany({ data: uniqueCampusIds.map((campusId) => ({ programId: prog.id, campusId })) });
    }
    return prog;
  });
  await audit({
    userId: req.user.id,
    action: id ? 'PROGRAM_UPDATE' : 'PROGRAM_CREATE',
    entityType: 'Program',
    entityId: p.id,
    summary: `${id ? 'Updated' : 'Added'} program ${p.code} (${p.active ? 'active' : 'phased out'}; offered at ${uniqueCampusIds.length} campus(es))`,
    ip: clientIp(req),
  });
  await validateStudents('ALL', { actorId: req.user.id, scope: 'PROGRAM_CHANGE', reason: `Program ${p.code} changed`, recordRun: true, email: false });
  return p;
}

router.post('/programs', async (req, res) => {
  const input = programSchema.parse(req.body || {});
  if (await prisma.program.findUnique({ where: { code: input.code } })) throw conflict(`Program code ${input.code} already exists.`);
  res.status(201).json(await saveProgram(null, input, req));
});

router.put('/programs/:id', async (req, res) => {
  const id = idParam(req);
  const input = programSchema.parse(req.body || {});
  const clash = await prisma.program.findFirst({ where: { code: input.code, id: { not: id } } });
  if (clash) throw conflict(`Program code ${input.code} is already used by another program.`);
  res.json(await saveProgram(id, input, req));
});

// ------------------------------------------------------------------ system status & backup / restore

function uploadDirStats(dir) {
  try {
    if (!fs.existsSync(dir)) return { files: 0, totalBytes: 0 };
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    let files = 0;
    let totalBytes = 0;
    for (const e of entries) {
      if (!e.isFile()) continue;
      files++;
      try {
        totalBytes += fs.statSync(path.join(dir, e.name)).size;
      } catch {
        /* ignore disappearing file */
      }
    }
    return { files, totalBytes };
  } catch {
    return { files: 0, totalBytes: 0 };
  }
}

router.get('/system-status', async (req, res) => {
  const [students, archivedStudents, users, rules, enabledRules, requirements, documents, openFlags, lastBackup, lastRestore] = await Promise.all([
    prisma.student.count({ where: { deletedAt: null } }),
    prisma.student.count({ where: { deletedAt: { not: null } } }),
    prisma.user.count(),
    prisma.validationRule.count(),
    prisma.validationRule.count({ where: { enabled: true } }),
    prisma.requirement.count({ where: { active: true } }),
    prisma.document.count(),
    prisma.validationFlag.count({ where: { status: 'OPEN', statusEffect: { not: 'ADVISORY' }, student: { deletedAt: null } } }),
    prisma.auditLog.findFirst({ where: { action: 'BACKUP_CREATED' }, orderBy: { createdAt: 'desc' }, include: { user: { select: { firstName: true, lastName: true } } } }),
    prisma.auditLog.findFirst({ where: { action: 'BACKUP_RESTORED' }, orderBy: { createdAt: 'desc' }, include: { user: { select: { firstName: true, lastName: true } } } }),
  ]);
  const uploads = uploadDirStats(config.uploadDir);
  res.json({
    database: 'ok',
    uptimeSeconds: Math.round(process.uptime()),
    nodeVersion: process.version,
    emailMode: config.smtp.host ? 'smtp' : 'log',
    sessionTimeoutMinutes: config.sessionTimeoutMinutes,
    maxUploadMb: Math.round(config.maxUploadBytes / (1024 * 1024)),
    counts: { students, archivedStudents, users, rules, enabledRules, requirements, documents, openFlags },
    uploads,
    lastBackup: lastBackup ? { at: lastBackup.createdAt, by: userName(lastBackup.user) || 'System', summary: lastBackup.summary } : null,
    lastRestore: lastRestore ? { at: lastRestore.createdAt, by: userName(lastRestore.user) || 'System', summary: lastRestore.summary } : null,
  });
});

router.get('/backup', async (req, res) => {
  const format = String(req.query.format || 'json');
  if (!['json', 'sql'].includes(format)) throw badRequest('Format must be json or sql.');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  if (format === 'sql') {
    const sql = await createSqlDump();
    await audit({ userId: req.user.id, action: 'BACKUP_CREATED', summary: 'Downloaded SQL dump backup', ip: clientIp(req) });
    res.setHeader('Content-Type', 'application/sql; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="chmsu-sirms-backup-${stamp}.sql"`);
    return res.send(sql);
  }
  await audit({ userId: req.user.id, action: 'BACKUP_CREATED', summary: 'Downloaded JSON backup', ip: clientIp(req) });
  const backup = await createJsonBackup();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="chmsu-sirms-backup-${stamp}.json"`);
  return res.send(JSON.stringify(backup));
});

router.post('/restore', uploadBackup, async (req, res) => {
  if (req.body?.confirm !== 'RESTORE') throw badRequest('Type RESTORE to confirm. Restoring replaces ALL current data.');
  if (!req.file) throw badRequest('Choose a .json backup file.');
  let backup;
  try {
    backup = JSON.parse(req.file.buffer.toString('utf8'));
  } catch {
    throw badRequest('The file is not valid JSON.');
  }
  let counts;
  try {
    counts = await restoreJsonBackup(backup);
  } catch (err) {
    throw badRequest(`Restore failed and no changes were made: ${err.message}`);
  }
  const actorStillExists = await prisma.user.findUnique({ where: { id: req.user.id } });
  await audit({
    userId: actorStillExists ? req.user.id : null,
    action: 'BACKUP_RESTORED',
    summary: `Database restored from backup created ${backup.meta?.createdAt || 'unknown date'} by ${req.user.email}`,
    details: { counts },
    ip: clientIp(req),
  });
  res.json({ ok: true, counts });
});

export default router;
