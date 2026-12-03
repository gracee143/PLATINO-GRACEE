// Unit tests for the validation engine: every seeded rule has at least one passing and one
// failing case, plus checks for Unknown handling, templates and status computation.
import { describe, it, expect } from 'vitest';
import { RULES, REQUIREMENTS } from '../src/seed/seedData.js';
import { buildContext, evaluateStudent, computeRecordStatus, fillTemplate, parseRule } from '../src/validation/engine.js';
import { normalizeParams, RULE_TYPES } from '../src/validation/ruleTypes.js';
import { jaroWinkler } from '../src/validation/similarity.js';
import { shiftIso, todayIso } from '../src/lib/dates.js';

const today = todayIso();
const PROGRAMS = {
  BSIS: { id: 1, code: 'BSIS', name: 'BS Information Systems', durationYears: 4, active: true },
  BSCRIM: { id: 7, code: 'BSCRIM', name: 'BS Criminology', durationYears: 4, active: true },
  BSC: { id: 9, code: 'BSC', name: 'BS Commerce (phased out)', durationYears: 4, active: false },
};
const CAMPUSES = { ALJ: { id: 1, code: 'ALJ', name: 'Alijis' }, TAL: { id: 2, code: 'TAL', name: 'Talisay' } };
const OFFERINGS = [
  { programId: 1, campusId: 1 },
  { programId: 9, campusId: 1 },
  { programId: 7, campusId: 1 },
];
const REQS = REQUIREMENTS.map((r, i) => ({
  id: i + 1,
  code: r.code,
  name: r.name,
  isRequired: r.isRequired,
  active: true,
  enrollmentTypes: r.enrollmentTypes,
  programIds: (r.programCodes || []).map((c) => PROGRAMS[c].id),
}));
const reqId = (code) => REQS.find((r) => r.code === code).id;
const allVerified = () => new Map(REQS.map((r) => [r.id, { requirementId: r.id, status: 'VERIFIED' }]));

function base(over = {}) {
  return {
    id: 1,
    studentNumber: 'CHMSU-2026-00001',
    lastName: 'Santos',
    firstName: 'Maria',
    middleName: 'Lopez',
    suffix: null,
    birthdate: shiftIso(today, { years: -19, days: -40 }),
    sex: 'Female',
    civilStatus: 'Single',
    contactNumber: '09171234567',
    email: 'maria.santos@example.com',
    province: 'Negros Occidental',
    city: 'Bacolod City',
    barangay: 'Alijis',
    streetAddress: '1 Rizal St.',
    guardianName: 'Rosa Santos',
    guardianContact: '09181234567',
    guardianRelationship: 'Mother',
    previousSchool: null,
    programId: 1,
    program: PROGRAMS.BSIS,
    yearLevel: 1,
    section: '1A',
    campusId: 1,
    campus: CAMPUSES.ALJ,
    academicYear: '2026-2027',
    semester: '1st Semester',
    enrollmentType: 'NEW',
    enrollmentStatus: 'ENROLLED',
    checklist: allVerified(),
    ...over,
  };
}

const other = (over = {}) =>
  base({
    id: 2,
    studentNumber: 'CHMSU-2026-00002',
    lastName: 'Reyes',
    firstName: 'Paolo',
    birthdate: shiftIso(today, { years: -21, days: -100 }),
    email: 'paolo.reyes@example.com',
    ...over,
  });

const RULE = Object.fromEntries(RULES.map((r, i) => [r.code, parseRule({ ...r, id: i + 1, enabled: true, params: JSON.stringify(r.params), enrollmentTypes: '[]' })]));

function evaluate(code, student, { population, notDuplicatePairs = [] } = {}) {
  const ctx = buildContext({ population: population || [student], requirements: REQS, offerings: OFFERINGS, notDuplicatePairs, today });
  const { results } = evaluateStudent(student, [RULE[code]], ctx);
  return results[0];
}

const minor = shiftIso(today, { years: -16, days: -20 });
const withItem = (code, status, extra = {}) => {
  const m = allVerified();
  m.set(reqId(code), { requirementId: reqId(code), status, ...extra });
  return m;
};

// [ruleCode, passing student/options, failing student/options]
const CASES = {
  'R-01': [base(), base({ lastName: null })],
  'R-02': [base(), base({ birthdate: null })],
  'R-03': [base(), base({ sex: '  ' })],
  'R-04': [base(), base({ contactNumber: null })],
  'R-05': [base(), base({ email: '' })],
  'R-06': [base(), base({ barangay: null })],
  'R-07': [base(), base({ programId: null, program: null })],
  'R-08': [base(), base({ semester: null })],
  'R-09': [base({ birthdate: minor }), base({ birthdate: minor, guardianName: null })],
  'R-10': [base({ enrollmentType: 'TRANSFEREE', yearLevel: 2, previousSchool: 'University of St. La Salle' }), base({ enrollmentType: 'TRANSFEREE', yearLevel: 2, previousSchool: null })],
  'R-11': [base(), base({ checklist: withItem('REQ-02', 'PENDING') })],
  'R-12': [base(), base({ checklist: withItem('REQ-02', 'SUBMITTED') })],
  'R-13': [base(), base({ checklist: withItem('REQ-13', 'PENDING') })],
  'R-14': [
    { s: base(), population: [base(), other()] },
    { s: base(), population: [base(), other({ studentNumber: 'CHMSU-2026-00001' })] },
  ],
  'R-15': [
    { s: base(), population: [base(), other({ firstName: 'Maria', lastName: 'Santos' })] },
    { s: base(), population: [base(), other({ firstName: 'maria ', lastName: 'SANTOS', birthdate: base().birthdate })] },
  ],
  'R-16': [
    { s: base(), population: [base(), other({ firstName: 'Mariah', lastName: 'Santos' })] },
    { s: base(), population: [base(), other({ firstName: 'Mariah', lastName: 'Santos', birthdate: base().birthdate })] },
  ],
  'R-17': [
    { s: base(), population: [base(), other()] },
    { s: base(), population: [base(), other({ email: 'MARIA.SANTOS@example.com' })] },
  ],
  'R-18': [base(), base({ email: 'maria.santos@example' })],
  'R-19': [base(), base({ contactNumber: '0917-123-4567' })],
  'R-20': [base(), base({ guardianContact: '12345' })],
  'R-21': [base(), base({ birthdate: shiftIso(today, { days: 30 }) })],
  'R-22': [base(), base({ birthdate: shiftIso(today, { years: -12 }) })],
  'R-23': [base(), base({ academicYear: '2026-2028' })],
  'R-24': [base(), base({ sex: 'M' })],
  'R-25': [base(), base({ semester: 'First Sem' })],
  'R-26': [base(), base({ yearLevel: 3 })],
  'R-27': [base({ enrollmentType: 'CONTINUING', yearLevel: 4 }), base({ enrollmentType: 'CONTINUING', yearLevel: 6 })],
  'R-28': [base(), base({ programId: 9, program: PROGRAMS.BSC })],
  'R-29': [base(), base({ programId: null, program: null, section: '2A' })],
  'R-30': [base(), base({ campusId: 2, campus: CAMPUSES.TAL })],
};

describe('validation engine - every seeded rule', () => {
  it('ships at least 20 rules and a test case for each', () => {
    expect(RULES.length).toBeGreaterThanOrEqual(20);
    expect(Object.keys(CASES).sort()).toEqual(RULES.map((r) => r.code).sort());
  });

  for (const r of RULES) {
    describe(`${r.code} ${r.name}`, () => {
      const [passCase, failCase] = CASES[r.code];
      const unpack = (c) => (c.s ? [c.s, { population: c.population }] : [c, {}]);

      it('passes on a valid record', () => {
        const [s, opts] = unpack(passCase);
        expect(evaluate(r.code, s, opts).outcome).toBe('PASS');
      });

      it('fails on an invalid record with a plain-language explanation and fix guidance', () => {
        const [s, opts] = unpack(failCase);
        const res = evaluate(r.code, s, opts);
        expect(res.outcome).toBe('FAIL');
        expect(res.findings.length).toBeGreaterThan(0);
        for (const f of res.findings) {
          expect(f.ruleCode).toBe(r.code);
          expect(f.message.length).toBeGreaterThan(15);
          expect(f.guidance.length).toBeGreaterThan(15);
          expect(f.message).not.toMatch(/\{\w+\}/);
          expect(f.guidance).not.toMatch(/\{\w+\}/);
        }
      });
    });
  }
});

describe('validation engine - behaviour', () => {
  it('marks a rule Unknown (not passed) when the data it needs is missing', () => {
    expect(evaluate('R-18', base({ email: null })).outcome).toBe('UNKNOWN');
    expect(evaluate('R-22', base({ birthdate: null })).outcome).toBe('UNKNOWN');
    expect(evaluate('R-09', base({ birthdate: null })).outcome).toBe('UNKNOWN');
    expect(evaluate('R-30', base({ programId: null, program: null })).outcome).toBe('UNKNOWN');
  });

  it('treats optional fields and non-applicable rules as Not Applicable', () => {
    expect(evaluate('R-20', base({ guardianContact: null })).outcome).toBe('NA');
    expect(evaluate('R-09', base()).outcome).toBe('NA');
    expect(evaluate('R-10', base()).outcome).toBe('NA');
    expect(evaluate('R-26', base({ enrollmentType: 'CONTINUING', yearLevel: 3 })).outcome).toBe('NA');
  });

  it('assesses required and optional documents separately', () => {
    const s = base({ checklist: withItem('REQ-13', 'PENDING') });
    expect(evaluate('R-11', s).outcome).toBe('PASS');
    expect(evaluate('R-13', s).outcome).toBe('FAIL');
    expect(RULE['R-13'].statusEffect).toBe('ADVISORY');
  });

  it('explains a missing document with the requirement and enrollment type (spec example)', () => {
    const res = evaluate('R-12', base({ checklist: withItem('REQ-02', 'SUBMITTED') }));
    expect(res.findings[0].message).toBe('PSA Birth Certificate is required for New students but has not been verified.');
    expect(res.findings[0].fingerprint).toBe('R-12|REQ-02');
  });

  it('includes the rejection reason for rejected documents', () => {
    const res = evaluate('R-11', base({ checklist: withItem('REQ-02', 'REJECTED', { rejectionReason: 'Blurred scan' }) }));
    expect(res.findings[0].message).toContain('rejected (Blurred scan)');
  });

  it('applies program-scoped requirements only to that program', () => {
    const crim = base({ programId: 7, program: PROGRAMS.BSCRIM, checklist: new Map([...allVerified()].filter(([id]) => id !== reqId('REQ-12'))) });
    expect(evaluate('R-11', crim).findings.map((f) => f.detail.requirementCode)).toEqual(['REQ-12']);
    const bsis = base({ checklist: new Map([...allVerified()].filter(([id]) => id !== reqId('REQ-12'))) });
    expect(evaluate('R-11', bsis).outcome).toBe('PASS');
  });

  it('ignores duplicate pairs reviewed as "not a duplicate"', () => {
    const pop = [base(), other({ firstName: 'Maria', lastName: 'Santos', birthdate: base().birthdate })];
    expect(evaluate('R-15', base(), { population: pop }).outcome).toBe('FAIL');
    expect(evaluate('R-15', base(), { population: pop, notDuplicatePairs: [[1, 2]] }).outcome).toBe('PASS');
  });

  it('fuzzy matching scores near-identical names highly and different names low', () => {
    expect(jaroWinkler('jhonpauldelacruz', 'johnpauldelacruz')).toBeGreaterThan(0.95);
    expect(jaroWinkler('mariasantos', 'paoloreyes')).toBeLessThan(0.7);
  });

  it('computes record status with priority Flagged > Incomplete > For Verification > Complete', () => {
    const f = (statusEffect) => ({ statusEffect });
    expect(computeRecordStatus([])).toBe('COMPLETE');
    expect(computeRecordStatus([f('ADVISORY')])).toBe('COMPLETE');
    expect(computeRecordStatus([f('FOR_VERIFICATION')])).toBe('FOR_VERIFICATION');
    expect(computeRecordStatus([f('FOR_VERIFICATION'), f('INCOMPLETE')])).toBe('INCOMPLETE');
    expect(computeRecordStatus([f('INCOMPLETE'), f('FLAGGED')])).toBe('FLAGGED');
  });

  it('skips disabled rules and rules limited to other enrollment types', () => {
    const ctx = buildContext({ population: [base()], requirements: REQS, offerings: OFFERINGS, today });
    const disabled = { ...RULE['R-01'], enabled: false };
    expect(evaluateStudent(base({ lastName: null }), [disabled], ctx).results).toHaveLength(0);
    const onlyTransferees = { ...RULE['R-01'], enrollmentTypes: ['TRANSFEREE'] };
    expect(evaluateStudent(base({ lastName: null }), [onlyTransferees], ctx).results[0].outcome).toBe('NA');
  });

  it('fills message templates and keeps unknown placeholders visible', () => {
    expect(fillTemplate('{a} and {b}', { a: 'X' })).toBe('X and {b}');
  });

  it('validates rule parameters before saving', () => {
    expect(() => normalizeParams('FORMAT_REGEX', { field: 'email', pattern: '([' })).toThrow(/regular expression/);
    expect(() => normalizeParams('REQUIRED_FIELD', { fields: ['notAField'] })).toThrow(/unknown field/);
    expect(() => normalizeParams('AGE_RANGE', { min: 30, max: 10 })).toThrow();
    expect(normalizeParams('REQUIRED_FIELD', { fields: 'lastName, firstName' })).toEqual({ fields: ['lastName', 'firstName'] });
    expect(Object.keys(RULE_TYPES).length).toBeGreaterThanOrEqual(15);
  });
});
