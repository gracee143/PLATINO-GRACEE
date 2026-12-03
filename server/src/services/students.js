import { z } from 'zod';
import { parse as parseCsv } from 'csv-parse/sync';
import { prisma as defaultPrisma } from '../db.js';
import {
  ENROLLMENT_TYPES,
  ENROLLMENT_STATUSES,
  ENROLLMENT_TYPE_LABELS,
  ENROLLMENT_STATUS_LABELS,
  RECORD_STATUS_LABELS,
} from '../lib/constants.js';
import { isValidIsoDate } from '../lib/dates.js';
import { audit, diffFields } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';
import { nextStudentNumber, currentAdmissionYear } from '../lib/studentNumber.js';
import { notifyStudent } from '../lib/notify.js';
import { STUDENT_FIELDS, fullName } from '../validation/fields.js';
import { syncChecklist } from './checklist.js';
import { validateStudents, loadEngineData } from '../validation/service.js';
import { evaluateStudent, parseRequirement } from '../validation/engine.js';
import { applicableRequirements } from '../validation/ruleTypes.js';

// ---------------------------------------------------------------- input schema

const emptyToNull = (v) => {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string') {
    const t = v.trim();
    return t === '' ? null : t;
  }
  return v;
};
const toIntOrNull = (v) => {
  const e = emptyToNull(v);
  if (e === null) return null;
  const n = Number(e);
  return Number.isFinite(n) ? n : e;
};
const optStr = (max) => z.preprocess(emptyToNull, z.string().max(max, `Maximum ${max} characters.`).nullable());
const optInt = (min, max) => z.preprocess(toIntOrNull, z.number({ error: 'Must be a number.' }).int().min(min).max(max).nullable());

/** Structural validation only. Business rules (formats, consistency, duplicates) are left to the
 *  validation engine so that problems are recorded and explained instead of silently rejected. */
export const studentInputSchema = z.object({
  studentNumber: optStr(30).optional(),
  lastName: optStr(80),
  firstName: optStr(80),
  middleName: optStr(80),
  suffix: optStr(10),
  birthdate: z.preprocess(
    emptyToNull,
    z.string().refine(isValidIsoDate, 'Enter a valid date (YYYY-MM-DD).').nullable(),
  ),
  sex: optStr(20),
  civilStatus: optStr(20),
  contactNumber: optStr(30),
  email: optStr(120),
  province: optStr(80),
  city: optStr(80),
  barangay: optStr(80),
  streetAddress: optStr(200),
  guardianName: optStr(120),
  guardianContact: optStr(30),
  guardianRelationship: optStr(40),
  previousSchool: optStr(200),
  programId: optInt(1, 1_000_000),
  yearLevel: optInt(1, 10),
  section: optStr(20),
  campusId: optInt(1, 1_000_000),
  academicYear: optStr(20),
  semester: optStr(30),
  enrollmentType: z.enum(ENROLLMENT_TYPES, { error: 'Choose an enrollment type.' }),
  enrollmentStatus: z.preprocess(
    (v) => emptyToNull(v) ?? 'PENDING',
    z.enum(ENROLLMENT_STATUSES, { error: 'Choose a valid enrollment status.' }),
  ),
});

export const EDITABLE_FIELDS = Object.keys(studentInputSchema.shape);
const FIELD_LABELS = Object.fromEntries(EDITABLE_FIELDS.map((f) => [f, STUDENT_FIELDS[f] || f]));

async function assertReferences(data, db) {
  if (data.programId != null && !(await db.program.findUnique({ where: { id: data.programId } }))) {
    throw badRequest('Selected program does not exist.');
  }
  if (data.campusId != null && !(await db.campus.findUnique({ where: { id: data.campusId } }))) {
    throw badRequest('Selected campus does not exist.');
  }
}

// ---------------------------------------------------------------- serialization

export function serializeStudent(s) {
  if (!s) return null;
  return {
    id: s.id,
    studentNumber: s.studentNumber,
    lastName: s.lastName,
    firstName: s.firstName,
    middleName: s.middleName,
    suffix: s.suffix,
    fullName: fullName(s),
    birthdate: s.birthdate,
    sex: s.sex,
    civilStatus: s.civilStatus,
    contactNumber: s.contactNumber,
    email: s.email,
    province: s.province,
    city: s.city,
    barangay: s.barangay,
    streetAddress: s.streetAddress,
    guardianName: s.guardianName,
    guardianContact: s.guardianContact,
    guardianRelationship: s.guardianRelationship,
    previousSchool: s.previousSchool,
    programId: s.programId,
    program: s.program ? { id: s.program.id, code: s.program.code, name: s.program.name, active: s.program.active } : null,
    yearLevel: s.yearLevel,
    section: s.section,
    campusId: s.campusId,
    campus: s.campus ? { id: s.campus.id, code: s.campus.code, name: s.campus.name } : null,
    academicYear: s.academicYear,
    semester: s.semester,
    enrollmentType: s.enrollmentType,
    enrollmentTypeLabel: ENROLLMENT_TYPE_LABELS[s.enrollmentType] || s.enrollmentType,
    enrollmentStatus: s.enrollmentStatus,
    enrollmentStatusLabel: ENROLLMENT_STATUS_LABELS[s.enrollmentStatus] || s.enrollmentStatus,
    recordStatus: s.recordStatus,
    recordStatusLabel: RECORD_STATUS_LABELS[s.recordStatus] || s.recordStatus,
    lastValidatedAt: s.lastValidatedAt,
    userId: s.userId,
    hasAccount: !!s.userId,
    mergedIntoId: s.mergedIntoId,
    deletedAt: s.deletedAt,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

// ---------------------------------------------------------------- list / filters

const SORTS = {
  studentNumber: (o) => [{ studentNumber: o }],
  name: (o) => [{ lastName: o }, { firstName: o }],
  yearLevel: (o) => [{ yearLevel: o }, { lastName: 'asc' }],
  recordStatus: (o) => [{ recordStatus: o }, { lastName: 'asc' }],
  updatedAt: (o) => [{ updatedAt: o }],
  createdAt: (o) => [{ createdAt: o }],
};

export function buildStudentWhere(q = {}) {
  const where = { deletedAt: q.archived === '1' || q.archived === 'true' ? { not: null } : null };
  const s = typeof q.search === 'string' ? q.search.trim() : '';
  if (s) {
    where.OR = [
      { studentNumber: { contains: s, mode: 'insensitive' } },
      { lastName: { contains: s, mode: 'insensitive' } },
      { firstName: { contains: s, mode: 'insensitive' } },
      { email: { contains: s, mode: 'insensitive' } },
    ];
  }
  const int = (v) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
  if (int(q.programId)) where.programId = int(q.programId);
  if (int(q.campusId)) where.campusId = int(q.campusId);
  if (int(q.yearLevel)) where.yearLevel = int(q.yearLevel);
  for (const key of ['recordStatus', 'enrollmentStatus', 'enrollmentType', 'academicYear', 'semester', 'section']) {
    if (typeof q[key] === 'string' && q[key]) where[key] = q[key];
  }
  return where;
}

export async function listStudents(q, db = defaultPrisma) {
  const where = buildStudentWhere(q);
  const page = Math.max(1, Number.parseInt(q.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(5, Number.parseInt(q.pageSize, 10) || 20));
  const order = q.order === 'desc' ? 'desc' : 'asc';
  const orderBy = (SORTS[q.sort] || SORTS.name)(order);
  const { recordStatus: _ignored, ...whereAllStatuses } = where;
  const [total, rows, grouped, reqRows] = await Promise.all([
    db.student.count({ where }),
    db.student.findMany({
      where,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        program: true,
        campus: true,
        requirements: { select: { requirementId: true, status: true } },
        _count: { select: { flags: { where: { status: 'OPEN', statusEffect: { not: 'ADVISORY' } } } } },
      },
    }),
    db.student.groupBy({ by: ['recordStatus'], where: whereAllStatuses, _count: { _all: true } }),
    db.requirement.findMany({ where: { active: true } }),
  ]);
  const reqs = reqRows.map(parseRequirement);
  const statusCounts = { ALL: 0, COMPLETE: 0, INCOMPLETE: 0, FOR_VERIFICATION: 0, FLAGGED: 0 };
  for (const g of grouped) {
    statusCounts[g.recordStatus] = g._count._all;
    statusCounts.ALL += g._count._all;
  }
  return {
    total,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
    statusCounts,
    items: rows.map((r) => {
      const required = applicableRequirements(reqs, r).filter((x) => x.isRequired);
      const st = new Map(r.requirements.map((i) => [i.requirementId, i.status]));
      return {
        ...serializeStudent(r),
        openFlags: r._count.flags,
        requiredTotal: required.length,
        requiredVerified: required.filter((x) => st.get(x.id) === 'VERIFIED').length,
      };
    }),
  };
}

// ---------------------------------------------------------------- create / update

export async function createStudent(input, { actor = null, ip = null, validate = true, reason = 'Record created' } = {}, db = defaultPrisma) {
  const data = studentInputSchema.parse(input);
  await assertReferences(data, db);
  if (!data.studentNumber) data.studentNumber = await nextStudentNumber(await currentAdmissionYear(db), db);
  const s = await db.student.create({ data });
  await syncChecklist(s.id, db);
  await audit(
    {
      userId: actor?.id ?? null,
      action: 'STUDENT_CREATE',
      entityType: 'Student',
      entityId: s.id,
      summary: `Created student record ${s.studentNumber}`,
      ip,
    },
    db,
  );
  let validation = null;
  if (validate) validation = await validateStudents([s.id], { actorId: actor?.id ?? null, scope: 'AUTO', reason }, db);
  return { student: s, validation };
}

export async function updateStudent(id, input, { actor = null, ip = null } = {}, db = defaultPrisma) {
  const before = await db.student.findUnique({ where: { id } });
  if (!before || before.deletedAt) throw notFound('Student record not found.');
  const data = studentInputSchema.parse(input);
  await assertReferences(data, db);
  if (!data.studentNumber) data.studentNumber = before.studentNumber;
  const after = await db.student.update({ where: { id }, data });
  const changes = diffFields(before, after, FIELD_LABELS);
  if (changes.length) {
    await audit(
      {
        userId: actor?.id ?? null,
        action: 'STUDENT_UPDATE',
        entityType: 'Student',
        entityId: id,
        summary: `Updated ${changes.map((c) => c.label).join(', ')} of ${after.studentNumber}`,
        details: { changes },
        ip,
      },
      db,
    );
  }
  if (before.enrollmentType !== after.enrollmentType || before.programId !== after.programId) {
    await syncChecklist(id, db);
  }
  if (before.enrollmentStatus !== after.enrollmentStatus) {
    await recordEnrollmentStatusChange(after, before.enrollmentStatus, 'Updated in record form', actor, db);
  }
  const validation = await validateStudents([id], { actorId: actor?.id ?? null, scope: 'AUTO', reason: 'Record updated' }, db);
  return { student: after, changes, validation };
}

async function recordEnrollmentStatusChange(student, fromStatus, reason, actor, db) {
  await db.statusHistory.create({
    data: {
      studentId: student.id,
      kind: 'ENROLLMENT',
      fromStatus,
      toStatus: student.enrollmentStatus,
      reason,
      changedById: actor?.id ?? null,
    },
  });
  await notifyStudent(
    student.id,
    {
      type: 'INFO',
      title: `Enrollment status: ${ENROLLMENT_STATUS_LABELS[student.enrollmentStatus]}`,
      message: `Your enrollment status was changed from ${ENROLLMENT_STATUS_LABELS[fromStatus] || fromStatus} to ${ENROLLMENT_STATUS_LABELS[student.enrollmentStatus]}.${reason ? ` Remarks: ${reason}` : ''}`,
      link: '/portal',
    },
    { email: true },
    db,
  );
}

export async function changeEnrollmentStatus(id, status, reason, { actor, ip }, db = defaultPrisma) {
  if (!ENROLLMENT_STATUSES.includes(status)) throw badRequest('Choose a valid enrollment status.');
  const before = await db.student.findUnique({ where: { id } });
  if (!before || before.deletedAt) throw notFound('Student record not found.');
  if (before.enrollmentStatus === status) return before;
  const after = await db.student.update({ where: { id }, data: { enrollmentStatus: status } });
  await recordEnrollmentStatusChange(after, before.enrollmentStatus, reason || null, actor, db);
  await audit(
    {
      userId: actor?.id ?? null,
      action: 'ENROLLMENT_STATUS_CHANGE',
      entityType: 'Student',
      entityId: id,
      summary: `Enrollment status of ${after.studentNumber}: ${ENROLLMENT_STATUS_LABELS[before.enrollmentStatus]} -> ${ENROLLMENT_STATUS_LABELS[status]}`,
      details: { changes: [{ field: 'enrollmentStatus', label: 'Enrollment status', from: before.enrollmentStatus, to: status }], reason },
      ip,
    },
    db,
  );
  await validateStudents([id], { actorId: actor?.id ?? null, scope: 'AUTO', reason: 'Enrollment status updated' }, db);
  return after;
}

/** Duplicate counterparts referenced by a student's open duplicate flags (both directions). */
async function duplicateCounterparts(id, db) {
  const own = await db.validationFlag.findMany({ where: { studentId: id, category: 'DUPLICATE', status: 'OPEN' }, select: { detail: true } });
  const ids = new Set();
  for (const f of own) {
    try {
      const other = JSON.parse(f.detail).otherStudentId;
      if (other) ids.add(other);
    } catch {
      /* ignore */
    }
  }
  return [...ids];
}

export async function archiveStudent(id, reason, { actor, ip }, db = defaultPrisma) {
  const s = await db.student.findUnique({ where: { id } });
  if (!s || s.deletedAt) throw notFound('Student record not found.');
  const counterparts = await duplicateCounterparts(id, db);
  await db.student.update({ where: { id }, data: { deletedAt: new Date() } });
  await db.validationFlag.updateMany({
    where: { studentId: id, status: 'OPEN' },
    data: { status: 'RESOLVED', resolvedAt: new Date(), resolvedById: actor?.id ?? null, resolutionNote: 'Record archived.' },
  });
  await audit(
    { userId: actor?.id ?? null, action: 'STUDENT_ARCHIVE', entityType: 'Student', entityId: id, summary: `Archived student record ${s.studentNumber}${reason ? ` - ${reason}` : ''}`, ip },
    db,
  );
  if (counterparts.length) await validateStudents(counterparts, { actorId: actor?.id ?? null, reason: 'Related record archived' }, db);
}

export async function restoreStudent(id, { actor, ip }, db = defaultPrisma) {
  const s = await db.student.findUnique({ where: { id } });
  if (!s || !s.deletedAt) throw notFound('Archived student record not found.');
  await db.student.update({ where: { id }, data: { deletedAt: null, mergedIntoId: null } });
  await audit(
    { userId: actor?.id ?? null, action: 'STUDENT_RESTORE', entityType: 'Student', entityId: id, summary: `Restored student record ${s.studentNumber}`, ip },
    db,
  );
  await syncChecklist(id, db);
  await validateStudents([id], { actorId: actor?.id ?? null, reason: 'Record restored' }, db);
}

// ---------------------------------------------------------------- CSV import / export

export const CSV_COLUMNS = [
  'studentNumber',
  'lastName',
  'firstName',
  'middleName',
  'suffix',
  'birthdate',
  'sex',
  'civilStatus',
  'contactNumber',
  'email',
  'province',
  'city',
  'barangay',
  'streetAddress',
  'guardianName',
  'guardianContact',
  'guardianRelationship',
  'previousSchool',
  'programCode',
  'yearLevel',
  'section',
  'campus',
  'academicYear',
  'semester',
  'enrollmentType',
  'enrollmentStatus',
];

export function studentToCsvRow(s) {
  return {
    ...Object.fromEntries(CSV_COLUMNS.map((c) => [c, s[c] ?? ''])),
    programCode: s.program?.code || '',
    campus: s.campus?.name || '',
    yearLevel: s.yearLevel ?? '',
    recordStatus: RECORD_STATUS_LABELS[s.recordStatus] || s.recordStatus,
  };
}

const DOC_RULE_TYPES = new Set(['REQUIRED_DOCUMENTS_SUBMITTED', 'REQUIRED_DOCUMENTS_VERIFIED', 'OPTIONAL_DOCUMENTS_SUBMITTED']);

function normalizeEnum(value, codes, labels) {
  if (!value) return null;
  const v = value.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (codes.includes(v)) return v;
  const byLabel = Object.entries(labels).find(([, l]) => l.toUpperCase().replace(/[\s-]+/g, '_') === v);
  return byLabel ? byLabel[0] : undefined;
}

function normalizeDate(v) {
  if (!v) return null;
  if (isValidIsoDate(v)) return v;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
  if (m) {
    const iso = `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    if (isValidIsoDate(iso)) return iso;
  }
  return undefined;
}

function parseImportRow(raw, lookups) {
  const get = (k) => (raw[k] === undefined || raw[k] === null ? '' : String(raw[k]).trim());
  const errors = [];
  const input = {};
  for (const c of CSV_COLUMNS) {
    if (!['programCode', 'campus', 'enrollmentType', 'enrollmentStatus', 'birthdate', 'yearLevel'].includes(c)) input[c] = get(c);
  }
  if (!get('lastName') && !get('firstName')) errors.push('Row has no last name or first name.');

  const programCode = get('programCode');
  if (programCode) {
    const p = lookups.programByCode.get(programCode.toUpperCase());
    if (!p) errors.push(`Unknown program code "${programCode}". Valid codes: ${[...lookups.programByCode.keys()].join(', ')}.`);
    else input.programId = p.id;
  }
  const campus = get('campus');
  if (campus) {
    const c = lookups.campusByKey.get(campus.toUpperCase());
    if (!c) errors.push(`Unknown campus "${campus}". Valid campuses: ${lookups.campusNames.join(', ')}.`);
    else input.campusId = c.id;
  }
  const et = normalizeEnum(get('enrollmentType'), ENROLLMENT_TYPES, ENROLLMENT_TYPE_LABELS);
  if (!et) errors.push(`Enrollment type "${get('enrollmentType')}" is missing or invalid. Use New, Transferee, Returnee or Continuing.`);
  else input.enrollmentType = et;
  if (get('enrollmentStatus')) {
    const es = normalizeEnum(get('enrollmentStatus'), ENROLLMENT_STATUSES, ENROLLMENT_STATUS_LABELS);
    if (!es) errors.push(`Enrollment status "${get('enrollmentStatus')}" is invalid.`);
    else input.enrollmentStatus = es;
  }
  if (get('birthdate')) {
    const d = normalizeDate(get('birthdate'));
    if (d === undefined) errors.push(`Birthdate "${get('birthdate')}" is not a valid date. Use YYYY-MM-DD.`);
    else input.birthdate = d;
  }
  if (get('yearLevel')) {
    const rawYear = get('yearLevel');
    const y = /^\d+$/.test(rawYear) ? Number.parseInt(rawYear, 10) : NaN;
    if (!Number.isInteger(y) || y < 1 || y > 10) errors.push(`Year level "${rawYear}" must be a whole number from 1 to 10.`);
    else input.yearLevel = y;
  }
  if (!errors.length) {
    const r = studentInputSchema.safeParse(input);
    if (!r.success) for (const i of r.error.issues) errors.push(`${STUDENT_FIELDS[i.path[0]] || i.path[0]}: ${i.message}`);
    else return { errors, data: r.data };
  }
  return { errors, data: null };
}

export async function importStudents(buffer, { dryRun = false, actor = null, ip = null } = {}, db = defaultPrisma) {
  let records;
  try {
    records = parseCsv(buffer, {
      columns: (header) => header.map((h) => String(h).trim()),
      skip_empty_lines: true,
      bom: true,
      trim: true,
      relax_column_count: true,
    });
  } catch (err) {
    throw badRequest(`Could not read the CSV file: ${err.message}`);
  }
  if (!records.length) throw badRequest('The CSV file has no data rows.');
  if (records.length > 2000) throw badRequest('Please import at most 2,000 rows at a time.');
  const headers = Object.keys(records[0]);
  const missingHeaders = ['lastName', 'firstName', 'enrollmentType'].filter((h) => !headers.includes(h));
  if (missingHeaders.length) {
    throw badRequest(`The CSV is missing required column(s): ${missingHeaders.join(', ')}. Download the template for the correct layout.`);
  }

  const [programs, campuses] = await Promise.all([db.program.findMany(), db.campus.findMany()]);
  const campusByKey = new Map();
  for (const c of campuses) {
    campusByKey.set(c.name.toUpperCase(), c);
    campusByKey.set(c.code.toUpperCase(), c);
  }
  const lookups = {
    programByCode: new Map(programs.map((p) => [p.code.toUpperCase(), p])),
    campusByKey,
    campusNames: campuses.map((c) => c.name),
  };
  const programById = new Map(programs.map((p) => [p.id, p]));
  const campusById = new Map(campuses.map((c) => [c.id, c]));

  const rows = records.map((raw, i) => {
    const { errors, data } = parseImportRow(raw, lookups);
    const name = [raw.firstName, raw.lastName].filter(Boolean).join(' ') || '(no name)';
    return { line: i + 2, name, studentNumber: data?.studentNumber || null, errors, data, issues: [], status: errors.length ? 'REJECTED' : null };
  });
  const valid = rows.filter((r) => r.data);

  if (dryRun) {
    const candidates = valid.map((r, idx) => ({
      ...r.data,
      id: -(idx + 1),
      studentNumber: r.data.studentNumber || `(new row ${r.line})`,
      program: r.data.programId ? programById.get(r.data.programId) : null,
      campus: r.data.campusId ? campusById.get(r.data.campusId) : null,
      checklist: new Map(),
      deletedAt: null,
    }));
    const { rules, ctx } = await loadEngineData(db, { extraPopulation: candidates });
    const fieldRules = rules.filter((r) => !DOC_RULE_TYPES.has(r.type));
    valid.forEach((r, idx) => {
      const { findings } = evaluateStudent(candidates[idx], fieldRules, ctx);
      r.issues = findings
        .filter((f) => f.statusEffect !== 'ADVISORY')
        .map((f) => ({ ruleCode: f.ruleCode, message: f.message, severity: f.severity }));
      r.status = r.issues.length ? 'VALID_WITH_ISSUES' : 'VALID';
    });
  } else {
    const createdIds = [];
    for (const r of valid) {
      const { student } = await createStudent(r.data, { actor, ip, validate: false }, db);
      r.studentId = student.id;
      r.studentNumber = student.studentNumber;
      createdIds.push(student.id);
    }
    if (createdIds.length) {
      await validateStudents(createdIds, { actorId: actor?.id ?? null, scope: 'IMPORT', reason: 'Imported from CSV' }, db);
      const flags = await db.validationFlag.findMany({
        where: { studentId: { in: createdIds }, status: 'OPEN', statusEffect: { not: 'ADVISORY' } },
        orderBy: { ruleCode: 'asc' },
      });
      const byStudent = new Map();
      for (const f of flags) {
        if (!byStudent.has(f.studentId)) byStudent.set(f.studentId, []);
        byStudent.get(f.studentId).push({ ruleCode: f.ruleCode, message: f.message, severity: f.severity });
      }
      for (const r of valid) {
        r.issues = byStudent.get(r.studentId) || [];
        r.status = r.issues.length ? 'IMPORTED_WITH_ISSUES' : 'IMPORTED';
      }
    }
    await audit(
      {
        userId: actor?.id ?? null,
        action: 'STUDENT_IMPORT',
        entityType: 'Student',
        summary: `Imported ${createdIds.length} student record(s) from CSV; ${rows.length - valid.length} row(s) rejected.`,
        ip,
      },
      db,
    );
  }

  return {
    dryRun,
    total: rows.length,
    accepted: valid.length,
    rejected: rows.length - valid.length,
    withIssues: valid.filter((r) => r.issues.length).length,
    rows: rows.map(({ data, ...r }) => r),
  };
}
