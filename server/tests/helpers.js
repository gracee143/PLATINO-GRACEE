import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { seedDatabase, makeSamplePdf } from '../src/seed/seedDatabase.js';

export const app = createApp();
export { prisma, makeSamplePdf };

export const PASSWORDS = {
  admin: ['admin@chmsu.edu.ph', 'Admin@2026'],
  registrar: ['registrar@chmsu.edu.ph', 'Registrar@2026'],
  registrar2: ['registrar2@chmsu.edu.ph', 'Registrar@2026'],
  faculty1: ['faculty1@chmsu.edu.ph', 'Faculty@2026'],
  faculty2: ['faculty2@chmsu.edu.ph', 'Faculty@2026'],
};
export const STUDENT_PASSWORD = 'Student@2026';

export async function seed() {
  return seedDatabase(prisma);
}

/** A cookie-keeping client with the CSRF header pre-applied to state-changing requests. */
export async function client() {
  const agent = request.agent(app);
  const res = await agent.get('/api/auth/csrf');
  const cookie = (res.headers['set-cookie'] || []).find((c) => c.startsWith('XSRF-TOKEN='));
  const csrf = cookie.split(';')[0].split('=')[1];
  const withCsrf = (r) => r.set('X-XSRF-TOKEN', csrf);
  return {
    agent,
    csrf,
    get: (u) => agent.get(u),
    post: (u, body) => withCsrf(agent.post(u)).send(body ?? {}),
    put: (u, body) => withCsrf(agent.put(u)).send(body ?? {}),
    patch: (u, body) => withCsrf(agent.patch(u)).send(body ?? {}),
    del: (u, body) => withCsrf(agent.delete(u)).send(body ?? {}),
    upload: (u, buffer, filename, contentType, fields = {}) => {
      let r = withCsrf(agent.post(u)).attach('file', buffer, { filename, contentType });
      for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
      return r;
    },
  };
}

export async function login(email, password) {
  const c = await client();
  c.loginRes = await c.post('/api/auth/login', { email, password });
  return c;
}

export const loginAs = (who) => login(...PASSWORDS[who]);

/** Logs in a seeded student and acknowledges the privacy notice. */
export async function loginStudent(email) {
  const c = await login(email, STUDENT_PASSWORD);
  await c.post('/api/auth/accept-privacy');
  return c;
}

export async function openRuleCodes(studentId) {
  const flags = await prisma.validationFlag.findMany({
    where: { studentId, status: 'OPEN', statusEffect: { not: 'ADVISORY' } },
    select: { ruleCode: true },
  });
  return [...new Set(flags.map((f) => f.ruleCode))].sort();
}
