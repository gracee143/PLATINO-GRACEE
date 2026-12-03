// Seeds a complete, deterministic demo dataset. Every problem scenario is tagged so tests
// can confirm the validation engine flags it with the expected rule(s).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { BACKUP_MODELS } from '../lib/backup.js';
import { hashPassword } from '../lib/password.js';
import { todayIso, shiftIso } from '../lib/dates.js';
import { nextStudentNumber } from '../lib/studentNumber.js';
import { DEFAULT_SETTINGS } from '../services/settings.js';
import { syncChecklist } from '../services/checklist.js';
import { validateStudents } from '../validation/service.js';
import {
  CAMPUSES,
  PROGRAMS,
  REQUIREMENTS,
  RULES,
  STAFF,
  STUDENT_PASSWORD,
  FIRST_MALE,
  FIRST_FEMALE,
  LAST_NAMES,
  PLACES,
  PREVIOUS_SCHOOLS,
} from './seedData.js';

// --------------------------------------------------------------------------- scenarios
// docs: 'ok' = every applicable required document VERIFIED. Otherwise lists per requirement code.
// expect: open non-advisory rule codes after validation, and the resulting record status.

const S = (tag, program, campus, enrollmentType, yearLevel, extra = {}) => ({ tag, program, campus, enrollmentType, yearLevel, ...extra });

export const SCENARIOS = [
  // A. Complete and clean records (18)
  S('a1', 'BSIS', 'ALJ', 'NEW', 1, { persona: { firstName: 'Maria', lastName: 'Santos', middleName: 'Lopez', sex: 'Female' }, login: 'maria.santos' }),
  S('a2', 'BSCS', 'ALJ', 'CONTINUING', 2),
  S('a3', 'BSIT', 'TAL', 'CONTINUING', 3),
  S('a4', 'BEED', 'TAL', 'NEW', 1),
  S('a5', 'BSED', 'TAL', 'TRANSFEREE', 2),
  S('a6', 'BSHM', 'FT', 'CONTINUING', 2),
  S('a7', 'BSCRIM', 'FT', 'NEW', 1),
  S('a8', 'BSF', 'BIN', 'CONTINUING', 3),
  S('a9', 'BSIS', 'BIN', 'RETURNEE', 3),
  S('a10', 'BSCRIM', 'BIN', 'TRANSFEREE', 2),
  S('a11', 'BEED', 'BIN', 'CONTINUING', 4),
  S('a12', 'BSIS', 'FT', 'NEW', 1),
  S('a13', 'BSCS', 'ALJ', 'NEW', 1),
  S('a14', 'BSIT', 'ALJ', 'CONTINUING', 2),
  S('a15', 'BSED', 'TAL', 'CONTINUING', 4),
  S('a16', 'BSHM', 'TAL', 'RETURNEE', 2),
  S('a17', 'BSIS', 'ALJ', 'CONTINUING', 3),
  S('a18', 'BSF', 'BIN', 'NEW', 1),

  // B. Missing required fields (10)
  S('b1', 'BSIS', 'ALJ', 'CONTINUING', 2, { set: { birthdate: null }, expect: ['R-02'] }),
  S('b2', 'BEED', 'TAL', 'NEW', 1, { set: { birthdate: null }, expect: ['R-02'] }),
  S('b3', 'BSCS', 'ALJ', 'CONTINUING', 3, { set: { contactNumber: null }, expect: ['R-04'] }),
  S('b4', 'BSHM', 'FT', 'NEW', 1, { set: { contactNumber: null }, expect: ['R-04'] }),
  S('b5', 'BSIT', 'TAL', 'CONTINUING', 2, { set: { email: null }, expect: ['R-05'] }),
  S('b6', 'BSCRIM', 'FT', 'CONTINUING', 2, { set: { city: null, barangay: null }, expect: ['R-06'] }),
  S('b7', 'BSED', 'TAL', 'CONTINUING', 3, { set: { sex: null }, expect: ['R-03'] }),
  S('b8', 'BSIS', 'BIN', 'NEW', 1, { age: 17, set: { guardianName: null, guardianContact: null, guardianRelationship: null }, expect: ['R-09'] }),
  S('b9', 'BSCS', 'ALJ', 'TRANSFEREE', 2, { set: { previousSchool: null }, expect: ['R-10'] }),
  S('b10', 'BSF', 'BIN', 'CONTINUING', 2, { set: { academicYear: null, semester: null }, expect: ['R-08'] }),

  // C. Duplicate pairs (6)
  S('c1', 'BSIS', 'ALJ', 'CONTINUING', 3, { expect: ['R-14'], status: 'FLAGGED' }),
  S('c2', 'BSCS', 'ALJ', 'CONTINUING', 3, { sameNumberAs: 'c1', expect: ['R-14'], status: 'FLAGGED' }),
  S('c3', 'BEED', 'TAL', 'CONTINUING', 2, { persona: { firstName: 'Kristine', lastName: 'Gamboa', middleName: 'Reyes', sex: 'Female' }, expect: ['R-15', 'R-17'], status: 'FLAGGED' }),
  S('c4', 'BEED', 'TAL', 'RETURNEE', 2, { sameIdentityAs: 'c3', expect: ['R-15', 'R-17'], status: 'FLAGGED' }),
  S('c5', 'BSCRIM', 'FT', 'NEW', 1, { persona: { firstName: 'Jhon Paul', lastName: 'Dela Cruz', middleName: 'Medina', sex: 'Male' }, expect: ['R-16'], status: 'FLAGGED' }),
  S('c6', 'BSCRIM', 'FT', 'NEW', 1, { persona: { firstName: 'John Paul', lastName: 'Dela Cruz', middleName: 'Medina', sex: 'Male' }, sameBirthdateAs: 'c5', expect: ['R-16'], status: 'FLAGGED' }),

  // D. Format and consistency errors (11)
  S('d1', 'BSIS', 'ALJ', 'CONTINUING', 2, { persona: { firstName: 'Mark Anthony', lastName: 'Tan', middleName: 'Chua', sex: 'Male' }, login: 'mark.tan', set: { email: 'mark.tan@gmail' }, expect: ['R-18'], status: 'FLAGGED' }),
  S('d2', 'BSCS', 'ALJ', 'NEW', 1, { set: { contactNumber: '0917-123-456' }, expect: ['R-19'], status: 'FLAGGED' }),
  S('d3', 'BSIT', 'TAL', 'CONTINUING', 2, { set: { guardianContact: '12345' }, expect: ['R-20'], status: 'FLAGGED' }),
  S('d4', 'BEED', 'TAL', 'NEW', 1, { futureBirthdate: true, expect: ['R-21'], status: 'FLAGGED' }),
  S('d5', 'BSED', 'TAL', 'NEW', 1, { age: 13, expect: ['R-22'], status: 'FLAGGED' }),
  S('d6', 'BSHM', 'FT', 'CONTINUING', 3, { set: { academicYear: '2026-2028' }, expect: ['R-23'], status: 'FLAGGED' }),
  S('d7', 'BSIS', 'FT', 'NEW', 4, { expect: ['R-26'], status: 'FLAGGED' }),
  S('d8', 'BSCS', 'ALJ', 'CONTINUING', 5, { expect: ['R-27'], status: 'FLAGGED' }),
  S('d9', 'BSC', 'FT', 'CONTINUING', 4, { expect: ['R-28'], status: 'FLAGGED' }),
  S('d10', null, 'ALJ', 'CONTINUING', 2, { set: { section: '2A' }, expect: ['R-07', 'R-29'], status: 'FLAGGED' }),
  S('d11', 'BSF', 'TAL', 'CONTINUING', 2, { expect: ['R-30'], status: 'FLAGGED' }),

  // E. Pending requirements (15): 8 Incomplete, 7 For Verification
  S('e1', 'BSIS', 'ALJ', 'NEW', 1, { persona: { firstName: 'Andrea', lastName: 'Ledesma', middleName: 'Ong', sex: 'Female' }, login: 'andrea.ledesma', docs: { 'REQ-01': 'PENDING', 'REQ-05': 'PENDING' }, expect: ['R-11'], status: 'INCOMPLETE' }),
  S('e2', 'BEED', 'TAL', 'NEW', 1, { docs: { 'REQ-02': ['REJECTED', 'Blurred scan; please upload a clear copy of the PSA Birth Certificate'] }, expect: ['R-11'], status: 'INCOMPLETE' }),
  S('e3', 'BSCS', 'ALJ', 'TRANSFEREE', 2, { docs: { 'REQ-07': 'PENDING', 'REQ-08': 'PENDING' }, expect: ['R-11'], status: 'INCOMPLETE' }),
  S('e4', 'BSHM', 'FT', 'RETURNEE', 3, { docs: { 'REQ-09': 'PENDING' }, expect: ['R-11'], status: 'INCOMPLETE' }),
  S('e5', 'BSCRIM', 'BIN', 'NEW', 1, { docs: { 'REQ-12': ['REJECTED', 'Result is older than 6 months'], 'REQ-06': 'PENDING' }, expect: ['R-11'], status: 'INCOMPLETE' }),
  S('e6', 'BSF', 'BIN', 'CONTINUING', 2, { docs: { 'REQ-10': 'PENDING' }, expect: ['R-11'], status: 'INCOMPLETE' }),
  S('e7', 'BSED', 'TAL', 'NEW', 1, { docs: { 'REQ-03': 'PENDING', 'REQ-04': 'PENDING', 'REQ-11': 'PENDING' }, expect: ['R-11'], status: 'INCOMPLETE' }),
  S('e8', 'BSIS', 'FT', 'TRANSFEREE', 3, { docs: { 'REQ-02': 'PENDING' }, expect: ['R-11'], status: 'INCOMPLETE' }),
  S('e9', 'BSIS', 'ALJ', 'NEW', 1, { persona: { firstName: 'Joshua', lastName: 'Gonzaga', middleName: 'Rivera', sex: 'Male' }, login: 'joshua.gonzaga', docs: { 'REQ-01': 'SUBMITTED', 'REQ-02': 'SUBMITTED' }, expect: ['R-12'], status: 'FOR_VERIFICATION' }),
  S('e10', 'BSCS', 'ALJ', 'NEW', 1, { docs: { 'REQ-05': 'SUBMITTED' }, expect: ['R-12'], status: 'FOR_VERIFICATION' }),
  S('e11', 'BSED', 'TAL', 'TRANSFEREE', 2, { docs: { 'REQ-07': 'SUBMITTED', 'REQ-08': 'SUBMITTED' }, expect: ['R-12'], status: 'FOR_VERIFICATION' }),
  S('e12', 'BSIT', 'TAL', 'CONTINUING', 3, { docs: { 'REQ-10': 'SUBMITTED' }, expect: ['R-12'], status: 'FOR_VERIFICATION' }),
  S('e13', 'BSCRIM', 'FT', 'RETURNEE', 2, { docs: { 'REQ-09': 'SUBMITTED' }, expect: ['R-12'], status: 'FOR_VERIFICATION' }),
  S('e14', 'BSHM', 'TAL', 'NEW', 1, { docs: { 'REQ-06': 'SUBMITTED' }, expect: ['R-12'], status: 'FOR_VERIFICATION' }),
  S('e15', 'BEED', 'BIN', 'CONTINUING', 4, { docs: { 'REQ-11': 'SUBMITTED' }, expect: ['R-12'], status: 'FOR_VERIFICATION' }),
];

export function expectedOutcome(sc) {
  if (!sc.expect) return { rules: [], status: 'COMPLETE' };
  return { rules: [...sc.expect].sort(), status: sc.status || 'INCOMPLETE' };
}

// --------------------------------------------------------------------------- helpers

function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const slug = (s) =>
  String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

/** Minimal valid single-page PDF used as a stand-in for scanned documents. */
export function makeSamplePdf(lines) {
  const esc = (s) => String(s).replace(/[^\x20-\x7e]/g, '?').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const content = ['BT', '/F1 14 Tf', '18 TL', '72 740 Td', ...lines.map((l) => `(${esc(l)}) Tj T*`), 'ET'].join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

export async function wipeDatabase(prisma) {
  for (const m of [...BACKUP_MODELS].reverse()) await prisma[m].deleteMany({});
}

function clearUploads(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isFile()) fs.rmSync(p, { force: true });
  }
}

// --------------------------------------------------------------------------- main

export async function seedDatabase(db, { log = () => {}, uploadDir = config.uploadDir } = {}) {
  log('Clearing existing data…');
  await wipeDatabase(db);
  clearUploads(uploadDir);
  // One transaction makes SQLite seeding fast (a single disk sync instead of thousands).
  return db.$transaction((tx) => seedInner(tx, { log, uploadDir }), { timeout: 600000, maxWait: 20000 });
}

async function seedInner(prisma, { log, uploadDir }) {
  const rng = mulberry32(20261201);
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const today = todayIso();

  // Settings, campuses, programs, offerings
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) await prisma.setting.create({ data: { key, value } });
  const campusByCode = {};
  for (const c of CAMPUSES) campusByCode[c.code] = await prisma.campus.create({ data: c });
  const programByCode = {};
  for (const p of PROGRAMS) {
    const { campuses, ...data } = p;
    programByCode[p.code] = await prisma.program.create({ data: { ...data, active: p.active !== false } });
    await prisma.programOffering.createMany({ data: campuses.map((cc) => ({ programId: programByCode[p.code].id, campusId: campusByCode[cc].id })) });
  }

  // Requirements catalogue
  const reqByCode = {};
  for (const [i, r] of REQUIREMENTS.entries()) {
    reqByCode[r.code] = await prisma.requirement.create({
      data: {
        code: r.code,
        name: r.name,
        description: r.description,
        isRequired: r.isRequired,
        enrollmentTypes: JSON.stringify(r.enrollmentTypes),
        programIds: JSON.stringify((r.programCodes || []).map((c) => programByCode[c].id)),
        sortOrder: i + 1,
      },
    });
  }

  // Validation rules
  const ruleByCode = {};
  for (const [i, r] of RULES.entries()) {
    ruleByCode[r.code] = await prisma.validationRule.create({
      data: { ...r, description: r.description || null, params: JSON.stringify(r.params), enrollmentTypes: '[]', sortOrder: i + 1 },
    });
  }
  log(`Created ${RULES.length} validation rules and ${REQUIREMENTS.length} requirements.`);

  // Staff accounts
  const staffByEmail = {};
  for (const u of STAFF) {
    staffByEmail[u.email] = await prisma.user.create({
      data: { email: u.email, passwordHash: await hashPassword(u.password), firstName: u.firstName, lastName: u.lastName, role: u.role },
    });
    for (const a of u.assignments || []) {
      await prisma.facultyAssignment.create({ data: { userId: staffByEmail[u.email].id, programId: programByCode[a.program].id, section: a.section || null } });
    }
  }
  const registrar = staffByEmail['registrar@chmsu.edu.ph'];

  // Students
  const studentHash = await hashPassword(STUDENT_PASSWORD);
  const usedNames = new Set();
  const usedBirthdates = new Set();
  const usedLogins = new Set();
  const byTag = {};
  const ayStart = Number(DEFAULT_SETTINGS.activeAcademicYear.slice(0, 4));

  const uniqueBirthdate = (age) => {
    for (;;) {
      const d = shiftIso(today, { years: -age, days: -(10 + Math.floor(rng() * 340)) });
      if (!usedBirthdates.has(d)) {
        usedBirthdates.add(d);
        return d;
      }
    }
  };

  for (const [idx, sc] of SCENARIOS.entries()) {
    const sex = sc.persona?.sex || (rng() < 0.5 ? 'Male' : 'Female');
    let firstName;
    let lastName;
    if (sc.persona) {
      ({ firstName, lastName } = sc.persona);
    } else if (sc.sameIdentityAs) {
      firstName = byTag[sc.sameIdentityAs].record.firstName;
      lastName = byTag[sc.sameIdentityAs].record.lastName;
    } else {
      do {
        firstName = pick(sex === 'Male' ? FIRST_MALE : FIRST_FEMALE);
        lastName = pick(LAST_NAMES);
      } while (usedNames.has(`${firstName}|${lastName}`));
    }
    usedNames.add(`${firstName}|${lastName}`);
    const middleName = sc.persona?.middleName || (sc.sameIdentityAs ? byTag[sc.sameIdentityAs].record.middleName : pick(LAST_NAMES));
    const age = sc.age ?? 17 + sc.yearLevel + Math.floor(rng() * 2) + (sc.enrollmentType === 'RETURNEE' ? 2 : 0);
    let birthdate;
    if (sc.futureBirthdate) birthdate = shiftIso(today, { days: 120 });
    else if (sc.sameIdentityAs) birthdate = byTag[sc.sameIdentityAs].record.birthdate;
    else if (sc.sameBirthdateAs) birthdate = byTag[sc.sameBirthdateAs].record.birthdate;
    else birthdate = uniqueBirthdate(Math.max(age, sc.age ?? 18));

    const campusCode = sc.campus;
    const [city, barangays] = pick(PLACES[campusCode]);
    const mobile = () => `09${String(Math.floor(rng() * 1e9)).padStart(9, '0')}`;
    const email = sc.sameIdentityAs ? byTag[sc.sameIdentityAs].record.email : `${slug(firstName)}.${slug(lastName)}${10 + idx}@gmail.com`;
    const record = {
      lastName,
      firstName,
      middleName,
      suffix: null,
      birthdate,
      sex,
      civilStatus: 'Single',
      contactNumber: mobile(),
      email,
      province: 'Negros Occidental',
      city,
      barangay: pick(barangays),
      streetAddress: `${1 + Math.floor(rng() * 300)} ${pick(['Rizal', 'Mabini', 'Burgos', 'Lopez Jaena', 'Gatuslao', 'Lacson', 'Araneta'])} St.`,
      guardianName: `${pick(sex === 'Male' ? FIRST_FEMALE : FIRST_MALE)} ${lastName}`,
      guardianContact: mobile(),
      guardianRelationship: pick(['Mother', 'Father', 'Guardian']),
      previousSchool: sc.enrollmentType === 'TRANSFEREE' ? pick(PREVIOUS_SCHOOLS) : null,
      programId: sc.program ? programByCode[sc.program].id : null,
      yearLevel: sc.yearLevel,
      section: sc.program ? `${Math.min(sc.yearLevel, 4)}${rng() < 0.5 ? 'A' : 'B'}` : null,
      campusId: campusByCode[campusCode].id,
      academicYear: DEFAULT_SETTINGS.activeAcademicYear,
      semester: DEFAULT_SETTINGS.activeSemester,
      enrollmentType: sc.enrollmentType,
      enrollmentStatus: sc.docs ? 'PENDING' : 'ENROLLED',
      ...(sc.set || {}),
    };
    const admissionYear = ['NEW', 'TRANSFEREE'].includes(sc.enrollmentType) ? ayStart : ayStart - Math.min(sc.yearLevel - 1, 4);
    record.studentNumber = sc.sameNumberAs ? byTag[sc.sameNumberAs].record.studentNumber : await nextStudentNumber(admissionYear, prisma);

    // Portal account
    let login = sc.login || `${slug(firstName)}.${slug(lastName)}`;
    if (usedLogins.has(login)) login = `${login}${idx}`;
    usedLogins.add(login);
    const user = await prisma.user.create({
      data: {
        email: `${login}@student.chmsu.edu.ph`,
        passwordHash: studentHash,
        firstName: firstName || 'Student',
        lastName: lastName || String(idx),
        role: 'STUDENT',
        lastLoginAt: null,
      },
    });

    const created = await prisma.student.create({
      data: { ...record, userId: user.id, createdAt: new Date(Date.now() - (60 - idx) * 86400000 * 1.5) },
    });
    byTag[sc.tag] = { id: created.id, record, login: user.email };

    // Checklist and documents
    await syncChecklist(created.id, prisma);
    const items = await prisma.studentRequirement.findMany({ where: { studentId: created.id }, include: { requirement: true } });
    for (const item of items) {
      const spec = sc.docs?.[item.requirement.code];
      let status = item.requirement.isRequired ? 'VERIFIED' : rng() < 0.4 ? 'VERIFIED' : 'PENDING';
      let reason = null;
      if (spec) {
        if (Array.isArray(spec)) [status, reason] = spec;
        else status = spec;
      }
      if (status === 'PENDING') continue;
      const submittedAt = new Date(Date.now() - (5 + Math.floor(rng() * 40)) * 86400000);
      const storedName = `${crypto.randomBytes(16).toString('hex')}.pdf`;
      fs.writeFileSync(
        path.join(uploadDir, storedName),
        makeSamplePdf([
          'SAMPLE DOCUMENT - SEEDED DEMO DATA',
          '',
          item.requirement.name,
          `Student: ${firstName} ${lastName}`,
          `Student No.: ${record.studentNumber}`,
          '',
          'This is a placeholder file generated by the system seeder.',
          'It is not a real document.',
        ]),
      );
      await prisma.document.create({
        data: {
          studentId: created.id,
          studentRequirementId: item.id,
          originalName: `${item.requirement.code}-${slug(item.requirement.name).slice(0, 30)}.pdf`,
          storedName,
          mimeType: 'application/pdf',
          size: fs.statSync(path.join(uploadDir, storedName)).size,
          uploadedById: user.id,
          uploadedAt: submittedAt,
        },
      });
      await prisma.studentRequirement.update({
        where: { id: item.id },
        data: {
          status,
          submittedAt,
          rejectionReason: reason,
          verifiedAt: status === 'VERIFIED' ? new Date(submittedAt.getTime() + 2 * 86400000) : null,
          verifiedById: status === 'VERIFIED' ? registrar.id : null,
        },
      });
    }
  }
  log(`Created ${SCENARIOS.length} student records with portal accounts and documents.`);

  // Historical activity (resolved issues and past batch runs) so trend charts have data.
  const histRules = ['R-19', 'R-18', 'R-11', 'R-12', 'R-04', 'R-23', 'R-06', 'R-12', 'R-11', 'R-02'];
  const histMessages = {
    'R-19': 'Contact number "0917 555 0192" is not a valid Philippine mobile number (11 digits starting with 09, e.g. 09171234567).',
    'R-18': 'Email address "student@yahoo" is not in a valid format (expected something like name@example.com).',
    'R-11': 'Medical Certificate is required for New students but has not been submitted.',
    'R-12': 'PSA Birth Certificate is required for New students but has not been verified.',
    'R-04': 'No contact number is recorded, so the student cannot be reached about pending requirements.',
    'R-23': 'Academic year "2026" must be two consecutive years in the format YYYY-YYYY (e.g. 2026-2027).',
    'R-06': 'The home address is incomplete (Barangay not recorded).',
    'R-02': 'The student’s birthdate is not recorded (Unknown).',
  };
  const cleanIds = SCENARIOS.filter((s) => !s.expect).map((s) => byTag[s.tag].id);
  for (let i = 0; i < 46; i++) {
    const code = histRules[i % histRules.length];
    const rule = ruleByCode[code];
    const createdAt = new Date(Date.now() - (6 + Math.floor(rng() * 78)) * 86400000);
    const resolvedAt = new Date(Math.min(Date.now() - 86400000, createdAt.getTime() + (1 + Math.floor(rng() * 9)) * 86400000));
    await prisma.validationFlag.create({
      data: {
        studentId: pick(cleanIds),
        ruleId: rule.id,
        ruleCode: code,
        fingerprint: `${code}|hist-${i}`,
        category: rule.category,
        severity: rule.severity,
        statusEffect: rule.statusEffect,
        message: histMessages[code],
        guidance: rule.guidanceTemplate.replace('{requirement}', 'the document'),
        status: 'RESOLVED',
        createdAt,
        lastSeenAt: createdAt,
        resolvedAt,
        resolvedById: registrar.id,
        resolutionNote: 'Auto-resolved: the record now passes this rule.',
      },
    });
  }
  for (let w = 11; w >= 1; w--) {
    const startedAt = new Date(Date.now() - w * 7 * 86400000);
    await prisma.validationRun.create({
      data: {
        scope: 'ALL',
        startedAt,
        finishedAt: new Date(startedAt.getTime() + 1800),
        triggeredById: registrar.id,
        recordsChecked: 40 + (11 - w) * 2,
        flagsCreated: 3 + Math.floor(rng() * 6),
        flagsResolved: 2 + Math.floor(rng() * 7),
        summary: JSON.stringify({ statusCounts: {}, statusChanges: 0, newlyFlagged: 0 }),
      },
    });
  }

  // Initial validation of every record (creates current flags, statuses and notifications).
  const summary = await validateStudents('ALL', { scope: 'SEED', reason: 'Initial validation', recordRun: true, notify: true, email: false }, prisma);
  await prisma.auditLog.create({
    data: { action: 'SYSTEM_SEED', summary: `Database seeded with demo data (${SCENARIOS.length} students, ${RULES.length} rules).`, details: JSON.stringify(summary.statusCounts) },
  });
  log(`Initial validation: ${JSON.stringify(summary.statusCounts)}; ${summary.flagsCreated} open issues created.`);

  return {
    scenarios: Object.fromEntries(Object.entries(byTag).map(([t, v]) => [t, v.id])),
    logins: Object.fromEntries(Object.entries(byTag).map(([t, v]) => [t, v.login])),
    summary,
  };
}
