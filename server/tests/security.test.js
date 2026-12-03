// Authentication, session, CSRF and role-based access control tests.
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { csrfProtection } from '../src/middleware/csrf.js';
import { app, prisma, seed, client, login, loginAs, loginStudent, STUDENT_PASSWORD } from './helpers.js';

let ids;
let logins;

beforeAll(async () => {
  ({ scenarios: ids, logins } = await seed());
});

describe('authentication', () => {
  it('rejects unauthenticated API access with 401', async () => {
    const res = await request(app).get('/api/students');
    expect(res.status).toBe(401);
  });

  it('rejects state-changing requests without a CSRF token', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'admin@chmsu.edu.ph', password: 'Admin@2026' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CSRF_INVALID');
  });

  it('signs in with valid credentials using an httpOnly session cookie', async () => {
    const c = await loginAs('admin');
    expect(c.loginRes.status).toBe(200);
    expect(c.loginRes.body.user.role).toBe('ADMIN');
    expect(c.loginRes.body.user.passwordHash).toBeUndefined();
    const cookie = c.loginRes.headers['set-cookie'].find((x) => x.startsWith('sirms_session='));
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect((await c.get('/api/auth/me')).status).toBe(200);
  });

  it('gives the same generic error for a wrong password and an unknown account', async () => {
    const a = await login('admin@chmsu.edu.ph', 'wrong-password');
    const b = await login('nobody@chmsu.edu.ph', 'wrong-password');
    expect(a.loginRes.status).toBe(401);
    expect(b.loginRes.status).toBe(401);
    expect(a.loginRes.body.error).toBe(b.loginRes.body.error);
  });

  it('locks the account after 5 failed attempts, and an admin can unlock it', async () => {
    let last;
    for (let i = 0; i < 5; i++) last = await login('registrar2@chmsu.edu.ph', `bad-${i}`);
    expect(last.loginRes.status).toBe(423);
    const blocked = await loginAs('registrar2');
    expect(blocked.loginRes.status).toBe(423);
    const audit = await prisma.auditLog.count({ where: { action: 'ACCOUNT_LOCKED' } });
    expect(audit).toBeGreaterThan(0);

    const admin = await loginAs('admin');
    const user = await prisma.user.findUnique({ where: { email: 'registrar2@chmsu.edu.ph' } });
    expect((await admin.post(`/api/admin/users/${user.id}/unlock`)).status).toBe(200);
    expect((await loginAs('registrar2')).loginRes.status).toBe(200);
  });

  it('ends the session on logout and invalidates sessions after a password change', async () => {
    const c = await loginAs('registrar');
    await c.post('/api/auth/logout');
    expect((await c.get('/api/students')).status).toBe(401);

    const s1 = await loginAs('faculty2');
    const s2 = await loginAs('faculty2');
    const changed = await s1.post('/api/auth/change-password', { currentPassword: 'Faculty@2026', newPassword: 'NewFaculty@2027' });
    expect(changed.status).toBe(200);
    expect((await s2.get('/api/faculty/students')).status).toBe(401);
    expect((await s1.get('/api/faculty/students')).status).toBe(200);
    const weak = await s1.post('/api/auth/change-password', { currentPassword: 'NewFaculty@2027', newPassword: 'short' });
    expect(weak.status).toBe(400);
  });

  it('requires students to acknowledge the privacy notice before using the portal', async () => {
    const c = await login(logins.a1, STUDENT_PASSWORD);
    const blocked = await c.get('/api/portal/me');
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('PRIVACY_ACK_REQUIRED');
    expect((await c.get('/api/auth/privacy-notice')).body.text).toMatch(/Data Privacy Act/);
    await c.post('/api/auth/accept-privacy');
    expect((await c.get('/api/portal/me')).status).toBe(200);
  });

  it('forces a password change after an admin reset', async () => {
    const admin = await loginAs('admin');
    const user = await prisma.user.findUnique({ where: { email: logins.a2 } });
    const reset = await admin.post(`/api/admin/users/${user.id}/reset-password`);
    expect(reset.status).toBe(200);
    const c = await login(logins.a2, reset.body.tempPassword);
    expect(c.loginRes.status).toBe(200);
    expect(c.loginRes.body.user.mustChangePassword).toBe(true);
    const blocked = await c.get('/api/notifications');
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
  });
});

describe('role-based access control', () => {
  const matrix = [
    // [role, method, url, expected status]
    ['student', 'get', '/api/students', 403],
    ['student', 'get', '/api/dashboard', 403],
    ['student', 'get', '/api/admin/users', 403],
    ['student', 'get', '/api/reports/flagged', 403],
    ['student', 'get', '/api/faculty/students', 403],
    ['faculty1', 'get', '/api/students', 403],
    ['faculty1', 'get', '/api/validation/flags', 403],
    ['faculty1', 'get', '/api/portal/me', 403],
    ['faculty1', 'get', '/api/faculty/students', 200],
    ['registrar', 'get', '/api/students', 200],
    ['registrar', 'get', '/api/rules', 200],
    ['registrar', 'get', '/api/requirements', 200],
    ['registrar', 'get', '/api/admin/users', 403],
    ['registrar', 'get', '/api/admin/backup', 403],
    ['registrar', 'post', '/api/rules', 403],
    ['admin', 'get', '/api/admin/users', 200],
    ['admin', 'get', '/api/admin/audit', 200],
    ['admin', 'get', '/api/students', 200],
  ];
  const sessions = {};
  const getSession = async (role) => {
    if (!sessions[role]) sessions[role] = role === 'student' ? await loginStudent(logins.e1) : await loginAs(role);
    return sessions[role];
  };
  for (const [role, method, url, expected] of matrix) {
    it(`${role} ${method.toUpperCase()} ${url} -> ${expected}`, async () => {
      const c = await getSession(role);
      const res = await c[method](url);
      expect(res.status).toBe(expected);
    });
  }

  it('faculty see only students in their assigned programs, with no sensitive fields', async () => {
    const c = await loginAs('faculty1');
    const res = await c.get('/api/faculty/students?pageSize=100');
    expect(res.body.items.length).toBeGreaterThan(0);
    for (const s of res.body.items) {
      expect(['BSIS', 'BSCS']).toContain(s.program.code);
      expect(s.birthdate).toBeUndefined();
      expect(s.contactNumber).toBeUndefined();
      expect(s.guardianName).toBeUndefined();
    }
    const outsider = await c.get(`/api/faculty/students/${ids.a4}`); // BEED student
    expect(outsider.status).toBe(404);
    expect((await c.put(`/api/students/${ids.a1}`, {})).status).toBe(403);
  });

  it('students only see their own record and documents', async () => {
    const c = await loginStudent(logins.e9);
    const me = await c.get('/api/portal/me');
    expect(me.body.student.id).toBe(ids.e9);
    const otherDoc = await prisma.document.findFirst({ where: { studentId: ids.a1 } });
    expect((await c.get(`/api/documents/${otherDoc.id}/file`)).status).toBe(403);
    const ownDoc = await prisma.document.findFirst({ where: { studentId: ids.e9 } });
    const own = await c.get(`/api/documents/${ownDoc.id}/file`);
    expect(own.status).toBe(200);
    expect(own.headers['content-type']).toMatch(/application\/pdf/);

    const otherItem = await prisma.studentRequirement.findFirst({ where: { studentId: ids.a1 } });
    const upload = await c.upload(`/api/portal/requirements/${otherItem.id}/upload`, Buffer.from('%PDF-1.4 test'), 'x.pdf', 'application/pdf');
    expect(upload.status).toBe(403);
  });

  it('faculty can never download documents; registrar can', async () => {
    const doc = await prisma.document.findFirst({ where: { studentId: ids.a1 } });
    const faculty = await loginAs('faculty1');
    expect((await faculty.get(`/api/documents/${doc.id}/file`)).status).toBe(403);
    const registrar = await loginAs('registrar');
    expect((await registrar.get(`/api/documents/${doc.id}/file`)).status).toBe(200);
  });

  it('treats SQL-like search input as plain text (parameterised queries)', async () => {
    const c = await loginAs('registrar');
    const res = await c.get(`/api/students?search=${encodeURIComponent("' OR 1=1 --")}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
  });

  it('rejects a deactivated account immediately, even with an existing session', async () => {
    const c = await loginStudent(logins.a3);
    expect((await c.get('/api/portal/me')).status).toBe(200);
    const admin = await loginAs('admin');
    const user = await prisma.user.findUnique({ where: { email: logins.a3 } });
    await admin.patch(`/api/admin/users/${user.id}/active`, { active: false });
    expect((await c.get('/api/portal/me')).status).toBe(401);
  });

  it('sets security headers, checks DB in /api/health, and compresses large JSON', async () => {
    const c = await client();
    const res = await c.get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('ok');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();

    const branding = await c.get('/api/auth/branding');
    expect(branding.status).toBe(200);
    expect(branding.body.institutionShortName).toBe('CHMSU');
    expect(Array.isArray(branding.body.campuses)).toBe(true);

    const admin = await loginAs('admin');
    const big = await admin.agent.get('/api/students?pageSize=100').set('Accept-Encoding', 'gzip');
    expect(big.status).toBe(200);
    expect(big.headers['content-encoding']).toBe('gzip');

    // Verify gzipMiddleware bridges backpressure on large piped static files (> 64 KB) without deadlocking
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { config } = await import('../src/config.js');
    const assetsDir = path.join(config.clientDist, 'assets');
    if (fs.existsSync(assetsDir)) {
      const bigCss = fs.readdirSync(assetsDir).find((f) => /^index-.*\.css$/.test(f));
      if (bigCss) {
        const assetRes = await request(app).get(`/assets/${bigCss}`).set('Accept-Encoding', 'gzip');
        expect(assetRes.status).toBe(200);
        expect(assetRes.headers['content-encoding']).toBe('gzip');
        expect(assetRes.text.length).toBeGreaterThan(50000);
      }
    }
  });

  it('audits logout and enforces role guards on new admin and faculty export endpoints', async () => {
    const reg = await loginAs('registrar');
    const logoutsBefore = await prisma.auditLog.count({ where: { action: 'LOGOUT' } });
    expect((await reg.post('/api/auth/logout')).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: 'LOGOUT' } })).toBe(logoutsBefore + 1);

    const reg2 = await loginAs('registrar');
    expect((await reg2.get('/api/admin/audit/export')).status).toBe(403);
    expect((await reg2.get('/api/admin/system-status')).status).toBe(403);
    expect((await reg2.get('/api/faculty/students/export')).status).toBe(403);

    const student = await loginStudent(logins.e9);
    expect((await student.get('/api/faculty/students/export')).status).toBe(403);

    const faculty = await loginAs('faculty1');
    const csv = await faculty.get('/api/faculty/students/export');
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain('Student No.');
    expect(csv.text).not.toContain('Birthdate');
    expect(csv.text).not.toContain('Guardian');
    expect(csv.text).not.toContain('BEED');
  });

  it('revokes session tokens server-side on logout, blocks archived student document downloads, and hardens CSP/CSRF/admin guards', async () => {
    // 1. Server-side JWT revocation on logout (replayed pre-logout cookie is rejected)
    const reg = await loginAs('registrar2');
    const rawCookie = reg.loginRes.headers['set-cookie'].find((c) => c.startsWith('sirms_session=')).split(';')[0];
    expect((await reg.post('/api/auth/logout')).status).toBe(200);
    expect((await request(app).get('/api/auth/me').set('Cookie', rawCookie)).status).toBe(401);

    // 2. CSRF timingSafeEqual safely rejects multi-byte UTF-8 headers of matching character length
    let csrfStatus = null;
    csrfProtection(
      { method: 'POST', cookies: { 'XSRF-TOKEN': 'a'.repeat(48) }, get: () => `é${'a'.repeat(47)}` },
      { status: (s) => ({ json: () => (csrfStatus = s) }) },
      () => {
        csrfStatus = 200;
      },
    );
    expect(csrfStatus).toBe(403);

    // 3. Document endpoint uses PDF-compatible CSP (object-src 'self') and blocks archived students
    const admin = await loginAs('admin');
    const student = await loginStudent(logins.a4);
    const doc = await prisma.document.findFirst({ where: { studentId: ids.a4 } });
    const okDoc = await student.get(`/api/documents/${doc.id}/file`);
    expect(okDoc.status).toBe(200);
    expect(okDoc.headers['content-security-policy']).toContain("object-src 'self'");
    expect(okDoc.headers['content-security-policy']).toContain("default-src 'none'");
    await admin.del(`/api/students/${ids.a4}`, { reason: 'Archive security test' });
    expect((await student.get(`/api/documents/${doc.id}/file`)).status).toBe(403);
    await admin.post(`/api/students/${ids.a4}/restore`);

    // 4. Admin cannot reset own password, and invalid audit dates / FK IDs return 400 (not 500)
    const me = (await admin.get('/api/auth/me')).body.user;
    expect((await admin.post(`/api/admin/users/${me.id}/reset-password`)).status).toBe(400);
    expect((await admin.get('/api/admin/audit?from=not-a-date')).status).toBe(400);
    expect((await admin.get('/api/admin/backup?format=xml')).status).toBe(400);
    expect(
      (await admin.post('/api/admin/programs', { code: 'BADFK', name: 'Bad FK Program', durationYears: 4, campusIds: [999999] })).status,
    ).toBe(400);
    expect(
      (
        await admin.post('/api/admin/users', {
          email: 'badfk.faculty@chmsu.edu.ph',
          firstName: 'Bad',
          lastName: 'Fk',
          role: 'FACULTY',
          assignments: [{ programId: 999999 }],
        })
      ).status,
    ).toBe(400);
  });
});
