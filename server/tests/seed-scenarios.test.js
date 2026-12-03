// Verification checklist item 3: after seeding and batch validation, every seeded problem record
// is flagged by the correct rule with a readable explanation, and every clean record is Complete.
import { describe, it, expect, beforeAll } from 'vitest';
import { prisma, seed, openRuleCodes, loginAs } from './helpers.js';
import { SCENARIOS, expectedOutcome } from '../src/seed/seedDatabase.js';

let ids;

beforeAll(async () => {
  ({ scenarios: ids } = await seed());
  // Run a batch validation through the API exactly as registrar staff would.
  const registrar = await loginAs('registrar');
  const run = await registrar.post('/api/validation/run', {});
  expect(run.status).toBe(200);
  expect(run.body.checked).toBe(60);
});

describe('seeded data', () => {
  it('has the required volume: 1 admin, 2 registrar, 3 faculty, 60 students, 20+ rules', async () => {
    const roles = await prisma.user.groupBy({ by: ['role'], _count: { _all: true } });
    const count = Object.fromEntries(roles.map((r) => [r.role, r._count._all]));
    expect(count).toEqual({ ADMIN: 1, REGISTRAR: 2, FACULTY: 3, STUDENT: 60 });
    expect(await prisma.student.count()).toBe(60);
    expect(await prisma.validationRule.count({ where: { enabled: true } })).toBeGreaterThanOrEqual(20);
    expect(await prisma.campus.count()).toBe(4);
    const types = await prisma.student.groupBy({ by: ['enrollmentType'], _count: { _all: true } });
    expect(types.map((t) => t.enrollmentType).sort()).toEqual(['CONTINUING', 'NEW', 'RETURNEE', 'TRANSFEREE']);
  });

  it('produces the intended mix of statuses', async () => {
    const g = await prisma.student.groupBy({ by: ['recordStatus'], _count: { _all: true } });
    const c = Object.fromEntries(g.map((x) => [x.recordStatus, x._count._all]));
    expect(c).toEqual({ COMPLETE: 18, INCOMPLETE: 18, FOR_VERIFICATION: 7, FLAGGED: 17 });
  });

  for (const sc of SCENARIOS) {
    const exp = expectedOutcome(sc);
    it(`${sc.tag}: ${exp.rules.length ? `flagged by ${exp.rules.join(', ')}` : 'clean record'} -> ${exp.status}`, async () => {
      const id = ids[sc.tag];
      const s = await prisma.student.findUnique({ where: { id } });
      expect(await openRuleCodes(id)).toEqual(exp.rules);
      expect(s.recordStatus).toBe(exp.status);
      const flags = await prisma.validationFlag.findMany({ where: { studentId: id, status: 'OPEN' } });
      for (const f of flags) {
        expect(f.message).not.toMatch(/\{\w+\}/);
        expect(f.guidance.length).toBeGreaterThan(10);
      }
    });
  }
});
