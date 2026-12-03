// End-to-end workflows through the HTTP API (verification checklist items 4 and 5, plus the
// other modules: records CRUD, CSV import/export, duplicates, rules, notifications, backup).
import { describe, it, expect, beforeAll } from 'vitest';
import { prisma, seed, loginAs, loginStudent, makeSamplePdf, openRuleCodes } from './helpers.js';

let ids;
let logins;

const pdf = (label) => makeSamplePdf([label]);
const binary = (res, cb) => {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

beforeAll(async () => {
  ({ scenarios: ids, logins } = await seed());
});

describe('document upload -> verification -> status -> notification', () => {
  it('runs the full requirement workflow for an incomplete student', async () => {
    const student = await loginStudent(logins.e1); // missing Form 138 and Medical Certificate
    const registrar = await loginAs('registrar');
    let me = (await student.get('/api/portal/me')).body;
    expect(me.student.recordStatus).toBe('INCOMPLETE');
    const pendingBefore = me.progress.requiredPending;
    expect(pendingBefore).toBe(2);
    const form138 = me.checklist.find((i) => i.code === 'REQ-01');
    const medical = me.checklist.find((i) => i.code === 'REQ-05');

    // Rejects fake content and wrong types
    const fake = await student.upload(`/api/portal/requirements/${form138.id}/upload`, Buffer.from('not really a pdf'), 'fake.pdf', 'application/pdf');
    expect(fake.status).toBe(400);
    const exe = await student.upload(`/api/portal/requirements/${form138.id}/upload`, Buffer.from('MZ'), 'virus.exe', 'application/octet-stream');
    expect(exe.status).toBe(400);

    // Upload both documents
    expect((await student.upload(`/api/portal/requirements/${form138.id}/upload`, pdf('Form 138'), 'form138.pdf', 'application/pdf')).status).toBe(201);
    me = (await student.get('/api/portal/me')).body;
    expect(me.checklist.find((i) => i.code === 'REQ-01').status).toBe('SUBMITTED');
    expect(me.student.recordStatus).toBe('INCOMPLETE'); // medical certificate still missing
    expect((await student.upload(`/api/portal/requirements/${medical.id}/upload`, pdf('Medical'), 'medical.pdf', 'application/pdf')).status).toBe(201);
    me = (await student.get('/api/portal/me')).body;
    expect(me.student.recordStatus).toBe('FOR_VERIFICATION');
    expect(me.issues.map((i) => i.ruleCode)).toEqual(['R-12', 'R-12']);

    // Registrar is notified of the uploads
    const regNotes = (await registrar.get('/api/notifications')).body.items;
    expect(regNotes.some((n) => n.title.includes('New document for verification'))).toBe(true);

    // Registrar rejects one, then verifies both
    const rej = await registrar.post(`/api/student-requirements/${form138.id}/reject`, { reason: 'Missing principal signature' });
    expect(rej.status).toBe(200);
    me = (await student.get('/api/portal/me')).body;
    expect(me.student.recordStatus).toBe('INCOMPLETE');
    expect(me.checklist.find((i) => i.code === 'REQ-01').rejectionReason).toBe('Missing principal signature');
    expect(me.issues.find((i) => i.ruleCode === 'R-11').message).toContain('Missing principal signature');

    expect((await student.upload(`/api/portal/requirements/${form138.id}/upload`, pdf('Form 138 signed'), 'form138-signed.pdf', 'application/pdf')).status).toBe(201);
    expect((await registrar.post(`/api/student-requirements/${form138.id}/verify`, {})).status).toBe(200);
    expect((await registrar.post(`/api/student-requirements/${medical.id}/verify`, {})).status).toBe(200);

    me = (await student.get('/api/portal/me')).body;
    expect(me.student.recordStatus).toBe('COMPLETE');
    expect(me.progress.requiredVerified).toBe(me.progress.requiredTotal);
    expect(me.issues).toHaveLength(0);

    // Student received notifications for rejection, verification and status changes
    const notes = (await student.get('/api/notifications?pageSize=50')).body.items.map((n) => n.title);
    expect(notes).toContain('Requirement rejected: Form 138 / SHS Report Card');
    expect(notes).toContain('Requirement verified: Medical Certificate');
    expect(notes).toContain('Your record status is now: Complete');
    const unread = (await student.get('/api/notifications/unread-count')).body.unread;
    expect(unread).toBeGreaterThan(0);
    await student.post('/api/notifications/read-all');
    expect((await student.get('/api/notifications/unread-count')).body.unread).toBe(0);

    // Status changes are logged
    const history = await prisma.statusHistory.findMany({ where: { studentId: ids.e1, kind: 'RECORD' }, orderBy: { changedAt: 'asc' } });
    expect(history.map((h) => h.toStatus)).toEqual(expect.arrayContaining(['FOR_VERIFICATION', 'INCOMPLETE', 'COMPLETE']));
  });

  it('lists submitted documents in the verification queue and removes them once verified', async () => {
    const registrar = await loginAs('registrar');
    const queue = (await registrar.get('/api/student-requirements/queue')).body;
    expect(queue.length).toBeGreaterThan(5);
    expect(queue[0]).toMatchObject({ requirement: expect.any(Object), student: expect.any(Object), document: expect.any(Object) });
    expect((await registrar.post(`/api/student-requirements/${queue[0].id}/verify`, {})).status).toBe(200);
    const after = (await registrar.get('/api/student-requirements/queue')).body;
    expect(after.find((i) => i.id === queue[0].id)).toBeUndefined();
    const student = await loginStudent(logins.a1);
    expect((await student.get('/api/student-requirements/queue')).status).toBe(403);
    const list = (await registrar.get('/api/students?pageSize=5')).body;
    expect(list.statusCounts.ALL).toBeGreaterThanOrEqual(60);
    expect(list.items[0]).toHaveProperty('requiredVerified');
  });

  it('lets registrar staff upload on behalf of a student and verify in one step', async () => {
    const registrar = await loginAs('registrar');
    const item = await prisma.studentRequirement.findFirst({ where: { studentId: ids.e6, requirement: { code: 'REQ-10' } } });
    const res = await registrar.upload(`/api/student-requirements/${item.id}/documents`, pdf('Clearance'), 'clearance.pdf', 'application/pdf', { verify: 'true' });
    expect(res.status).toBe(201);
    expect((await prisma.student.findUnique({ where: { id: ids.e6 } })).recordStatus).toBe('COMPLETE');
  });
});

describe('student records management', () => {
  it('creates a record with an auto-generated CHMSU student number and validates it immediately', async () => {
    const registrar = await loginAs('registrar');
    const program = await prisma.program.findUnique({ where: { code: 'BSIS' } });
    const campus = await prisma.campus.findUnique({ where: { code: 'ALJ' } });
    const res = await registrar.post('/api/students', {
      lastName: 'Bautista',
      firstName: 'Lorenzo',
      birthdate: '2007-03-10',
      sex: 'Male',
      contactNumber: '0917 222 3333',
      email: 'lorenzo.bautista@example.com',
      province: 'Negros Occidental',
      city: 'Bacolod City',
      barangay: 'Taculing',
      programId: program.id,
      campusId: campus.id,
      yearLevel: 1,
      section: '1A',
      academicYear: '2026-2027',
      semester: '1st Semester',
      enrollmentType: 'NEW',
    });
    expect(res.status).toBe(201);
    expect(res.body.studentNumber).toMatch(/^CHMSU-\d{4}-\d{5}$/);
    expect(res.body.recordStatus).toBe('FLAGGED');
    expect(await openRuleCodes(res.body.id)).toEqual(['R-11', 'R-19']);

    const detail = (await registrar.get(`/api/students/${res.body.id}`)).body;
    expect(detail.checklist.filter((i) => i.isRequired).length).toBe(7);
    expect(detail.ruleResults.find((r) => r.ruleCode === 'R-19').outcome).toBe('FAIL');
    expect(detail.ruleResults.find((r) => r.ruleCode === 'R-09').outcome).toBe('NA');

    // Fix the phone number: the flag resolves automatically and the change is in the history
    const fixed = await registrar.put(`/api/students/${res.body.id}`, { ...detail.student, contactNumber: '09172223333' });
    expect(fixed.status).toBe(200);
    expect(fixed.body.recordStatus).toBe('INCOMPLETE');
    const history = (await registrar.get(`/api/students/${res.body.id}/history`)).body;
    expect(history[0].details.changes[0]).toMatchObject({ field: 'contactNumber', from: '0917 222 3333', to: '09172223333' });
  });

  it('rejects structurally invalid input with field errors', async () => {
    const registrar = await loginAs('registrar');
    const res = await registrar.post('/api/students', { lastName: 'X', birthdate: '2007-02-30', enrollmentType: 'ALIEN' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.fields)).toEqual(expect.arrayContaining(['birthdate', 'enrollmentType']));
  });

  it('searches, filters, sorts and paginates', async () => {
    const registrar = await loginAs('registrar');
    const flagged = (await registrar.get('/api/students?recordStatus=FLAGGED&pageSize=5&page=1&sort=studentNumber&order=desc')).body;
    expect(flagged.items.length).toBe(5);
    expect(flagged.items.every((s) => s.recordStatus === 'FLAGGED')).toBe(true);
    const search = (await registrar.get('/api/students?search=Ledesma')).body;
    expect(search.items.some((s) => s.lastName === 'Ledesma')).toBe(true);
  });

  it('archives and restores a record (soft delete)', async () => {
    const registrar = await loginAs('registrar');
    expect((await registrar.del(`/api/students/${ids.a5}`, { reason: 'Test archive' })).status).toBe(200);
    expect((await registrar.get(`/api/students?search=${encodeURIComponent((await prisma.student.findUnique({ where: { id: ids.a5 } })).studentNumber)}`)).body.total).toBe(0);
    expect((await registrar.get('/api/students?archived=1')).body.items.some((s) => s.id === ids.a5)).toBe(true);
    expect((await registrar.post(`/api/students/${ids.a5}/restore`)).status).toBe(200);
    expect((await prisma.student.findUnique({ where: { id: ids.a5 } })).deletedAt).toBeNull();
  });

  it('changes enrollment status with a logged history entry and notifies the student', async () => {
    const registrar = await loginAs('registrar');
    const res = await registrar.patch(`/api/students/${ids.a7}/enrollment-status`, { status: 'ON_LEAVE', reason: 'Medical leave' });
    expect(res.status).toBe(200);
    const h = await prisma.statusHistory.findFirst({ where: { studentId: ids.a7, kind: 'ENROLLMENT' } });
    expect(h).toMatchObject({ fromStatus: 'ENROLLED', toStatus: 'ON_LEAVE', reason: 'Medical leave' });
  });

  it('exports CSV and imports CSV with per-row feedback (dry run and commit)', async () => {
    const registrar = await loginAs('registrar');
    const exp = await registrar.get('/api/students/export');
    expect(exp.status).toBe(200);
    expect(exp.headers['content-type']).toMatch(/text\/csv/);
    expect(exp.text.split('\n').length).toBeGreaterThan(60);

    const tpl = await registrar.get('/api/students/import-template');
    const header = tpl.text.replace(/^﻿/, '').split(/\r?\n/)[0];
    const csv = [
      header,
      ',Rivera,Paolo,Cruz,,2006-08-21,Male,Single,09175556666,paolo.rivera@example.com,Negros Occidental,Talisay City,Zone 12,,Ana Rivera,09175557777,Mother,,BSIT,1,1A,Talisay,2026-2027,1st Semester,New,Pending',
      ',Lopez,Dana,,,2006-13-40,Female,Single,09175556666,dana@example.com,Negros Occidental,Talisay City,Zone 12,,,,,,BSIT,1,1A,Talisay,2026-2027,1st Semester,New,Pending',
      ',Uy,Kim,,,2005-01-01,Female,Single,0917,kim@example,Negros Occidental,Talisay City,Zone 12,,,,,,BSXX,2,2A,Talisay,2026-2027,1st Semester,Continuing,Enrolled',
      ',Tan,Leo,,,2005-02-02,Male,Single,0917,leo@example,Negros Occidental,Bacolod City,Alijis,,,,,,BSIS,2,2A,Alijis,2026-2027,1st Semester,Continuing,Enrolled',
    ].join('\n');
    const dry = await registrar.upload('/api/students/import', Buffer.from(csv), 'students.csv', 'text/csv', { dryRun: 'true' });
    expect(dry.status).toBe(200);
    expect(dry.body).toMatchObject({ dryRun: true, total: 4, accepted: 2, rejected: 2 });
    expect(dry.body.rows[1].errors[0]).toMatch(/Birthdate/);
    expect(dry.body.rows[2].errors[0]).toMatch(/Unknown program code "BSXX"/);
    expect(dry.body.rows[3].issues.map((i) => i.ruleCode)).toEqual(expect.arrayContaining(['R-18', 'R-19']));
    const before = await prisma.student.count();
    expect(await prisma.student.count()).toBe(before);

    const commit = await registrar.upload('/api/students/import', Buffer.from(csv), 'students.csv', 'text/csv', { dryRun: 'false' });
    expect(commit.body).toMatchObject({ dryRun: false, accepted: 2, rejected: 2 });
    expect(commit.body.rows[0].status).toBe('IMPORTED_WITH_ISSUES'); // documents still missing
    expect(commit.body.rows[0].studentNumber).toMatch(/^CHMSU-/);
    expect(await prisma.student.count()).toBe(before + 2);
  });
});

describe('duplicates, flags and rules', () => {
  it('lists duplicate pairs, marks one as not duplicate and merges another', async () => {
    const registrar = await loginAs('registrar');
    let pairs = (await registrar.get('/api/validation/duplicates')).body;
    expect(pairs).toHaveLength(3);

    expect((await registrar.post('/api/validation/duplicates/not-duplicate', { aId: ids.c5, bId: ids.c6, note: 'Twins verified by PSA certificates' })).status).toBe(200);
    expect((await prisma.student.findUnique({ where: { id: ids.c5 } })).recordStatus).toBe('COMPLETE');

    const merge = await registrar.post('/api/validation/duplicates/merge', { primaryId: ids.c3, secondaryId: ids.c4, note: 'Same person' });
    expect(merge.status).toBe(200);
    const c4 = await prisma.student.findUnique({ where: { id: ids.c4 } });
    expect(c4.deletedAt).not.toBeNull();
    expect(c4.mergedIntoId).toBe(ids.c3);
    expect((await prisma.student.findUnique({ where: { id: ids.c3 } })).recordStatus).toBe('COMPLETE');

    pairs = (await registrar.get('/api/validation/duplicates')).body;
    expect(pairs).toHaveLength(1);
    expect(pairs[0].rules[0].code).toBe('R-14');
  });

  it('dismisses a flag with a reason and can reopen it', async () => {
    const registrar = await loginAs('registrar');
    const flag = await prisma.validationFlag.findFirst({ where: { studentId: ids.d3, status: 'OPEN', ruleCode: 'R-20' } });
    expect((await registrar.post(`/api/validation/flags/${flag.id}/dismiss`, { reason: 'x' })).status).toBe(400);
    expect((await registrar.post(`/api/validation/flags/${flag.id}/dismiss`, { reason: 'Guardian uses a landline; confirmed by phone' })).status).toBe(200);
    expect((await prisma.student.findUnique({ where: { id: ids.d3 } })).recordStatus).toBe('COMPLETE');
    expect((await registrar.post(`/api/validation/flags/${flag.id}/reopen`)).status).toBe(200);
    expect((await prisma.student.findUnique({ where: { id: ids.d3 } })).recordStatus).toBe('FLAGGED');
  });

  it('lets an administrator disable, re-enable, preview and create rules', async () => {
    const admin = await loginAs('admin');
    const rule = await prisma.validationRule.findUnique({ where: { code: 'R-18' } });
    await admin.patch(`/api/rules/${rule.id}/toggle`, { enabled: false });
    expect((await prisma.student.findUnique({ where: { id: ids.d1 } })).recordStatus).toBe('COMPLETE');
    await admin.patch(`/api/rules/${rule.id}/toggle`, { enabled: true });
    expect((await prisma.student.findUnique({ where: { id: ids.d1 } })).recordStatus).toBe('FLAGGED');

    const def = {
      code: 'R-31',
      name: 'Street address is required',
      category: 'COMPLETENESS',
      type: 'REQUIRED_FIELD',
      params: { fields: ['streetAddress'] },
      severity: 'LOW',
      statusEffect: 'ADVISORY',
      messageTemplate: 'The street address is not recorded ({fields}).',
      guidanceTemplate: 'Ask the student for the house number and street.',
    };
    const preview = await admin.post('/api/rules/preview', { ...def, params: { fields: ['suffix'] } });
    expect(preview.status).toBe(200);
    expect(preview.body.checked).toBeGreaterThan(50);
    expect(preview.body.tally.FAIL).toBeGreaterThan(50); // nobody in the seed has a suffix
    expect(preview.body.samples[0].message).toContain('Suffix');
    const created = await admin.post('/api/rules', def);
    expect(created.status).toBe(201);
    expect((await admin.post('/api/rules', def)).status).toBe(409);
    const bad = await admin.post('/api/rules', { ...def, code: 'R-32', type: 'FORMAT_REGEX', params: { field: 'email', pattern: '([' } });
    expect(bad.status).toBe(400);
    // Rules with flag history cannot be deleted (audit trail); they are disabled instead.
    const hasFlags = await prisma.validationFlag.count({ where: { ruleCode: 'R-31' } });
    expect((await admin.del(`/api/rules/${created.body.rule.id}`)).status).toBe(hasFlags ? 409 : 200);
    if (hasFlags) expect((await admin.patch(`/api/rules/${created.body.rule.id}/toggle`, { enabled: false })).status).toBe(200);
  });

  it('updates the requirements catalogue and regenerates checklists', async () => {
    const registrar = await loginAs('registrar');
    const res = await registrar.post('/api/requirements', {
      code: 'REQ-15',
      name: 'NSTP Serial Number Certificate',
      isRequired: true,
      enrollmentTypes: ['CONTINUING'],
      programIds: [],
      active: true,
      sortOrder: 15,
    });
    expect(res.status).toBe(201);
    const items = await prisma.studentRequirement.count({ where: { requirementId: res.body.requirement.id } });
    expect(items).toBeGreaterThan(5);
    expect((await prisma.student.findUnique({ where: { id: ids.a2 } })).recordStatus).toBe('INCOMPLETE');
    await registrar.patch(`/api/requirements/${res.body.requirement.id}/toggle`, { active: false });
    expect((await prisma.student.findUnique({ where: { id: ids.a2 } })).recordStatus).toBe('COMPLETE');
  });
});

describe('reports, dashboard and notifications', () => {
  const types = ['flagged', 'incomplete', 'duplicates', 'validation-summary', 'enrollment-summary'];
  for (const t of types) {
    it(`generates the ${t} report as JSON, CSV and PDF`, async () => {
      const registrar = await loginAs('registrar');
      const json = await registrar.get(`/api/reports/${t}`);
      expect(json.status).toBe(200);
      expect(json.body.sections.length).toBeGreaterThan(0);
      const csv = await registrar.get(`/api/reports/${t}?format=csv`);
      expect(csv.status).toBe(200);
      expect(csv.text).toContain('Carlos Hilado Memorial State University');
      expect(csv.text).toContain('Office of the University Registrar');
      const pdfRes = await registrar.get(`/api/reports/${t}?format=pdf`).buffer(true).parse(binary);
      expect(pdfRes.status).toBe(200);
      expect(pdfRes.headers['content-type']).toBe('application/pdf');
      expect(pdfRes.body.subarray(0, 5).toString()).toBe('%PDF-');
      expect(pdfRes.body.length).toBeGreaterThan(1500);
    });
  }

  it('filters the flagged report by rule and campus', async () => {
    const registrar = await loginAs('registrar');
    const r = (await registrar.get('/api/reports/flagged?ruleCode=R-14')).body;
    expect(r.sections[0].rows.every((x) => x.ruleCode === 'R-14')).toBe(true);
    expect(r.filtersText).toContain('R-14');
  });

  it('returns dashboard data with counts and chart series', async () => {
    const registrar = await loginAs('registrar');
    const d = (await registrar.get('/api/dashboard')).body;
    expect(d.totals.students).toBeGreaterThanOrEqual(60);
    expect(d.trend).toHaveLength(12);
    expect(d.trend.some((w) => w.resolved > 0)).toBe(true);
    expect(d.completionByProgram.length).toBeGreaterThan(4);
    expect(d.completionByCampus).toHaveLength(4);
  });

  it('sends reminders to students with outstanding requirements', async () => {
    const registrar = await loginAs('registrar');
    const res = await registrar.post('/api/notifications/reminders/pending-requirements', {});
    expect(res.status).toBe(200);
    expect(res.body.sent).toBeGreaterThan(3);
  });

  it('serves faculty a read-only summary', async () => {
    const faculty = await loginAs('faculty1');
    const sum = (await faculty.get('/api/faculty/summary')).body;
    expect(sum.total).toBeGreaterThan(5);
    const detail = await faculty.get(`/api/faculty/students/${ids.a1}`);
    expect(detail.status).toBe(200);
    expect(detail.body.requirements.length).toBeGreaterThan(0);
    expect(detail.body.requirements[0].documents).toBeUndefined();
  });
});

describe('administration', () => {
  it('creates users of every role, links students and assigns faculty', async () => {
    const admin = await loginAs('admin');
    const program = await prisma.program.findUnique({ where: { code: 'BSHM' } });
    const fac = await admin.post('/api/admin/users', {
      email: 'new.faculty@chmsu.edu.ph',
      firstName: 'New',
      lastName: 'Faculty',
      role: 'FACULTY',
      assignments: [{ programId: program.id }],
    });
    expect(fac.status).toBe(201);
    expect(fac.body.tempPassword).toMatch(/^Chmsu-/);
    expect(fac.body.user.assignments[0].program).toBe('BSHM');

    const unlinked = (await admin.get('/api/admin/users/unlinked-students')).body;
    expect(unlinked.length).toBeGreaterThan(0);
    const stu = await admin.post('/api/admin/users', {
      email: 'imported.student@student.chmsu.edu.ph',
      firstName: 'Imported',
      lastName: 'Student',
      role: 'STUDENT',
      studentId: unlinked[0].id,
    });
    expect(stu.status).toBe(201);
    expect(stu.body.user.student.id).toBe(unlinked[0].id);
    const audit = (await admin.get('/api/admin/audit?action=USER_CREATE')).body;
    expect(audit.total).toBe(2);
  });

  it('saves settings with validation', async () => {
    const admin = await loginAs('admin');
    const s = (await admin.get('/api/admin/settings')).body;
    expect(s.institutionName).toBe('Carlos Hilado Memorial State University');
    expect((await admin.put('/api/admin/settings', { ...s, activeAcademicYear: '2026-2028' })).status).toBe(400);
    expect((await admin.put('/api/admin/settings', { ...s, activeSemester: '2nd Semester' })).status).toBe(200);
  });

  it('backs up and restores the database (JSON) and produces an SQL dump', async () => {
    const admin = await loginAs('admin');
    const backupRes = await admin.get('/api/admin/backup');
    expect(backupRes.status).toBe(200);
    const backup = JSON.parse(backupRes.text);
    expect(backup.meta.format).toBe('sirms-backup');
    const studentsBefore = backup.data.student.length;

    const sql = await admin.get('/api/admin/backup?format=sql');
    expect(sql.text).toContain('CREATE TABLE "Student"');
    expect(sql.text).toContain('INSERT INTO "Student"');

    await prisma.student.updateMany({ data: { section: 'ZZ' } });
    const restore = await admin.upload('/api/admin/restore', Buffer.from(JSON.stringify(backup)), 'backup.json', 'application/json', { confirm: 'RESTORE' });
    expect(restore.status).toBe(200);
    expect(restore.body.counts.student).toBe(studentsBefore);
    expect(await prisma.student.count({ where: { section: 'ZZ' } })).toBe(0);

    const noConfirm = await admin.upload('/api/admin/restore', Buffer.from(JSON.stringify(backup)), 'backup.json', 'application/json');
    expect(noConfirm.status).toBe(400);
  });

  it('exports filtered audit logs, reports system status, and detects campus/program code conflicts', async () => {
    const admin = await loginAs('admin');
    const st = await admin.get('/api/admin/system-status');
    expect(st.status).toBe(200);
    expect(st.body.database).toBe('ok');
    expect(st.body.counts.students).toBeGreaterThanOrEqual(60);
    expect(st.body.lastBackup).not.toBeNull();

    const csv = await admin.get('/api/admin/audit/export?action=BACKUP_CREATED');
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain('BACKUP_CREATED');

    const [c1, c2] = await prisma.campus.findMany({ take: 2, orderBy: { id: 'asc' } });
    const clash = await admin.put(`/api/admin/campuses/${c2.id}`, { code: c1.code, name: c2.name, location: c2.location, active: true });
    expect(clash.status).toBe(409);
  });

  it('supports background batch validation jobs, selected-record validation, filtered queue, and bulk notifications', async () => {
    const registrar = await loginAs('registrar');

    // Async background batch job
    const start = await registrar.post('/api/validation/run', { async: true });
    expect(start.status).toBe(202);
    expect(start.body.id).toBeTruthy();
    let job = start.body;
    for (let i = 0; i < 60 && job.status === 'RUNNING'; i++) {
      await new Promise((r) => setTimeout(r, 100));
      job = (await registrar.get(`/api/validation/jobs/${job.id}`)).body;
    }
    expect(job.status).toBe('COMPLETED');
    expect(job.percent).toBe(100);
    expect(job.result.checked).toBeGreaterThanOrEqual(60);

    // Selected-student validation (exercises S1 targeted candidate lookup)
    const sel = await registrar.post('/api/validation/run', { studentIds: [ids.c1, ids.a1] });
    expect(sel.status).toBe(200);
    expect(sel.body.checked).toBe(2);
    expect(await openRuleCodes(ids.c1)).toContain('R-14');

    // Filtered verification queue sets X-Total-Count
    const q = await registrar.get('/api/student-requirements/queue?search=Gonzaga');
    expect(q.status).toBe(200);
    expect(Number(q.headers['x-total-count'])).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(q.body)).toBe(true);

    // Bulk custom notification
    const bulk = await registrar.post('/api/notifications/send', {
      studentIds: [ids.a1, ids.a2],
      title: 'Enrollment reminder',
      message: 'Please review your portal checklist before Friday.',
      email: false,
    });
    expect(bulk.status).toBe(200);
    expect(bulk.body.sent).toBe(2);
  });

  it('handles audit regression edge cases cleanly across records, rules, reports, notifications, and backup', async () => {
    const admin = await loginAs('admin');
    const registrar = await loginAs('registrar');

    // 1. COMPLETE students report 0 open non-advisory issues in GET /api/students
    const completeList = (await registrar.get('/api/students?recordStatus=COMPLETE&pageSize=100')).body;
    expect(completeList.items.length).toBeGreaterThan(0);
    expect(completeList.items.every((s) => s.openFlags === 0)).toBe(true);

    // 2. Rules preview accurately detects DUPLICATE_FIELD on non-base fields (contactNumber)
    await prisma.student.update({ where: { id: ids.a1 }, data: { contactNumber: '09179998877' } });
    await prisma.student.update({ where: { id: ids.a2 }, data: { contactNumber: '09179998877' } });
    const dupPreview = await admin.post('/api/rules/preview', {
      code: 'R-98',
      name: 'Duplicate mobile',
      category: 'DUPLICATE',
      type: 'DUPLICATE_FIELD',
      params: { field: 'contactNumber' },
      severity: 'MEDIUM',
      statusEffect: 'FLAGGED',
      messageTemplate: 'Duplicate {field} {value} with {otherStudentNumber}',
      guidanceTemplate: 'Verify mobile numbers.',
    });
    expect(dupPreview.status).toBe(200);
    expect(dupPreview.body.tally.FAIL).toBeGreaterThanOrEqual(2);

    // 3. CONDITIONAL_REQUIRED rejects non-numeric value for numeric comparison
    const badCond = await admin.post('/api/rules', {
      code: 'R-97',
      name: 'Bad numeric condition',
      category: 'CONSISTENCY',
      type: 'CONDITIONAL_REQUIRED',
      params: { condition: { field: 'age', op: 'lt', value: 'abc' }, fields: ['guardianName'] },
      severity: 'LOW',
      statusEffect: 'FLAGGED',
      messageTemplate: 'Missing {fields}',
      guidanceTemplate: 'Provide {fields}.',
    });
    expect(badCond.status).toBe(400);

    // 4. Auto-generated student number avoids colliding with manually entered student number
    const seq = await prisma.sequence.findUnique({ where: { key: 'studentNumber:2026' } });
    const manualNum = `CHMSU-2026-${String((seq?.value || 0) + 1).padStart(5, '0')}`;
    const m1 = await registrar.post('/api/students', { studentNumber: manualNum, lastName: 'Manual', firstName: 'Rec', enrollmentType: 'NEW' });
    const m2 = await registrar.post('/api/students', { lastName: 'Auto', firstName: 'Rec', enrollmentType: 'NEW' });
    expect(m1.status).toBe(201);
    expect(m2.status).toBe(201);
    expect(m2.body.studentNumber).not.toBe(m1.body.studentNumber);

    // 5. CSV import rejects non-numeric yearLevel like "2abc"
    const tpl = await registrar.get('/api/students/import-template');
    const header = tpl.text.replace(/^\uFEFF/, '').split(/\r?\n/)[0];
    const badYearCsv = `${header}\n,Edge,User,,,2006-05-05,Male,Single,09171234567,edge.yr@example.com,Negros Occidental,Talisay City,Zone 12,,,,,,BSIT,2abc,2A,Talisay,2026-2027,1st Semester,Continuing,Enrolled`;
    const dryBadYear = await registrar.upload('/api/students/import', Buffer.from(badYearCsv), 'bad-year.csv', 'text/csv', { dryRun: 'true' });
    expect(dryBadYear.status).toBe(200);
    expect(dryBadYear.body.rejected).toBe(1);
    expect(dryBadYear.body.rows[0].errors[0]).toMatch(/Year level/);

    // 6. Reports validate format before auditing, reject invalid ISO dates, and bound trend span
    const exportAuditBefore = await prisma.auditLog.count({ where: { action: 'REPORT_EXPORT' } });
    expect((await registrar.get('/api/reports/flagged?format=xml')).status).toBe(400);
    expect(await prisma.auditLog.count({ where: { action: 'REPORT_EXPORT' } })).toBe(exportAuditBefore);
    expect((await registrar.get('/api/reports/flagged?from=2026-02-30')).status).toBe(400);
    expect((await registrar.get('/api/reports/validation-summary?from=1900-01-01&to=2026-12-01')).status).toBe(400);

    // 7. Duplicate studentIds in /api/notifications/send do not miscount withoutAccount
    const dupNotify = await registrar.post('/api/notifications/send', {
      studentIds: [ids.a1, ids.a1, ids.a1],
      title: 'Dedup test',
      message: 'Testing deduplicated recipient counting.',
      email: false,
    });
    expect(dupNotify.status).toBe(200);
    expect(dupNotify.body).toEqual({ sent: 1, withoutAccount: 0 });

    // 8. Cannot reopen a dismissed flag on an archived student
    const openFlag = await prisma.validationFlag.findFirst({ where: { studentId: ids.d3, status: 'OPEN' } });
    expect((await registrar.post(`/api/validation/flags/${openFlag.id}/dismiss`, { reason: 'Temporary dismissal for test' })).status).toBe(200);
    expect((await registrar.del(`/api/students/${ids.d3}`, { reason: 'Archive test' })).status).toBe(200);
    expect((await registrar.post(`/api/validation/flags/${openFlag.id}/reopen`)).status).toBe(400);
    expect((await registrar.post(`/api/students/${ids.d3}/restore`)).status).toBe(200);

    // 9. Deactivated requirements block portal upload and are excluded from verification queue / dashboard count
    const subItem = await prisma.studentRequirement.findFirst({ where: { status: 'SUBMITTED', student: { deletedAt: null } } });
    await prisma.requirement.update({ where: { id: subItem.requirementId }, data: { active: false } });
    const qAfterDeact = (await registrar.get('/api/student-requirements/queue')).body;
    expect(qAfterDeact.some((x) => x.id === subItem.id)).toBe(false);
    const stuOwner = await prisma.student.findUnique({ where: { id: subItem.studentId }, include: { user: true } });
    const stuClient = await loginStudent(stuOwner.user.email);
    expect((await stuClient.upload(`/api/portal/requirements/${subItem.id}/upload`, pdf('Blocked'), 'x.pdf', 'application/pdf')).status).toBe(400);
    await prisma.requirement.update({ where: { id: subItem.requirementId }, data: { active: true } });

    // 10. Dashboard recentFlagged ranks MEDIUM above LOW severity
    await prisma.student.update({ where: { id: ids.a8 }, data: { guardianContact: '123', email: 'bad-email' } });
    await registrar.post(`/api/students/${ids.a8}/validate`, {});
    const dash = (await registrar.get('/api/dashboard')).body;
    const flaggedEntry = dash.recentFlagged.find((x) => x.id === ids.a8);
    expect(flaggedEntry?.severity).toBe('MEDIUM');

    // 11. Backup restore rejects data:null cleanly
    const nullBackup = await admin.upload(
      '/api/admin/restore',
      Buffer.from(JSON.stringify({ meta: { format: 'sirms-backup' }, data: null })),
      'bad.json',
      'application/json',
      { confirm: 'RESTORE' },
    );
    expect(nullBackup.status).toBe(400);
    expect(nullBackup.body.error).toMatch(/not a valid SIRMS backup/);
  });
});
