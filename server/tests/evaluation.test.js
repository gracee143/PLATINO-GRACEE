// Proposal Objective 6 validation performance evaluation:
// Evaluates all 30 seeded rules on a 200-record de-identified seeded-error dataset
// (100 clean complete records + 100 records with deliberate, known errors across
// Completeness, Duplicates, Format and Consistency) and verifies accuracy, precision,
// and recall >= 95%.

import { describe, it, expect } from 'vitest';
import { RULES, REQUIREMENTS, PROGRAMS, CAMPUSES } from '../src/seed/seedData.js';
import { parseRule, parseRequirement, buildContext, evaluateStudent, computeRecordStatus } from '../src/validation/engine.js';

const TODAY = '2026-11-26';

function buildReference() {
  const campuses = CAMPUSES.map((c, i) => ({ id: i + 1, ...c, active: true }));
  const campusByCode = new Map(campuses.map((c) => [c.code, c]));
  const programs = PROGRAMS.map((p, i) => ({ id: i + 1, ...p, active: p.active !== false }));
  const programByCode = new Map(programs.map((p) => [p.code, p]));
  const offerings = [];
  for (const p of programs) {
    for (const cc of p.campuses) offerings.push({ programId: p.id, campusId: campusByCode.get(cc).id });
  }
  const requirements = REQUIREMENTS.map((r, i) =>
    parseRequirement({
      id: i + 1,
      code: r.code,
      name: r.name,
      description: r.description,
      isRequired: r.isRequired,
      enrollmentTypes: JSON.stringify(r.enrollmentTypes),
      programIds: JSON.stringify((r.programCodes || []).map((c) => programByCode.get(c).id)),
      active: true,
      sortOrder: i + 1,
    }),
  );
  const rules = RULES.map((r, i) =>
    parseRule({
      id: i + 1,
      ...r,
      params: JSON.stringify(r.params || {}),
      enrollmentTypes: JSON.stringify(r.enrollmentTypes || []),
      enabled: true,
      sortOrder: i + 1,
    }),
  );
  return { campuses, campusByCode, programs, programByCode, offerings, requirements, rules };
}

const FIRST_POOL = [
  'Andres', 'Beatriz', 'Camilo', 'Daniela', 'Eduardo', 'Felicia', 'Gabriel', 'Helena', 'Ignacio', 'Juliana',
  'Kenneth', 'Lorena', 'Mateo', 'Natalia', 'Orlando', 'Patricia', 'Quentin', 'Rosario', 'Samuel', 'Teresa',
];
const LAST_POOL = [
  'Abad', 'Briones', 'Castillo', 'Domingo', 'Enriquez', 'Flores', 'Gomez', 'Herrera', 'Ibarra', 'Jimenez',
  'Kintanar', 'Lim', 'Mendoza', 'Navarro', 'Ocampo', 'Pascual', 'Quijano', 'Reyes', 'Santos', 'Tolentino',
];

function makeCleanRecord(id, ref) {
  const prog = ref.programByCode.get('BSIS');
  const camp = ref.campusByCode.get('ALJ');
  // Unique alphabetic first/last pair + distinct calendar birthdate across 200+ records
  const firstName = FIRST_POOL[(id - 1) % FIRST_POOL.length];
  const lastName = LAST_POOL[Math.floor((id - 1) / FIRST_POOL.length) % LAST_POOL.length];
  const baseDate = new Date(Date.UTC(2002, 0, 1 + id * 3));
  const birthdate = baseDate.toISOString().slice(0, 10);
  const checklist = new Map(ref.requirements.map((r) => [r.id, { status: 'VERIFIED', rejectionReason: null }]));
  return {
    id,
    studentNumber: `CHMSU-2026-${String(id).padStart(5, '0')}`,
    lastName,
    firstName,
    middleName: 'M',
    suffix: null,
    birthdate,
    sex: id % 2 === 0 ? 'Female' : 'Male',
    civilStatus: 'Single',
    contactNumber: `0917${String(1000000 + id).slice(-7)}`,
    email: `eval.student.${id}@example.com`,
    province: 'Negros Occidental',
    city: 'Bacolod City',
    barangay: 'Alijis',
    streetAddress: `${id} Main St.`,
    guardianName: 'Guardian Name',
    guardianContact: '09181234567',
    guardianRelationship: 'Mother',
    previousSchool: null,
    programId: prog.id,
    program: prog,
    campusId: camp.id,
    campus: camp,
    yearLevel: 2,
    section: '2A',
    academicYear: '2026-2027',
    semester: '1st Semester',
    enrollmentType: 'CONTINUING',
    enrollmentStatus: 'ENROLLED',
    checklist,
  };
}

describe('200-record de-identified seeded-error evaluation (Proposal Objective 6)', () => {
  it('achieves >= 95% accuracy, precision, and recall across 200 records', () => {
    const ref = buildReference();
    const dataset = [];

    // 100 clean, complete records (expected: no non-advisory issues -> COMPLETE)
    for (let i = 1; i <= 100; i++) {
      dataset.push({ record: makeCleanRecord(i, ref), expectError: false, expectedRule: null });
    }

    // 100 deliberate problem records covering completeness, duplicates, format, and consistency
    const phasedOut = ref.programByCode.get('BSC');
    const talisay = ref.campusByCode.get('TAL');
    const bsf = ref.programByCode.get('BSF'); // offered only at Binalbagan
    const form138 = ref.requirements.find((r) => r.code === 'REQ-01');
    const enrollForm = ref.requirements.find((r) => r.code === 'REQ-11');

    const errorMutations = [
      (r) => ({ ...r, lastName: '' }), // R-01 missing name
      (r) => ({ ...r, birthdate: null }), // R-02 missing birthdate
      (r) => ({ ...r, sex: '' }), // R-03 missing sex
      (r) => ({ ...r, contactNumber: null }), // R-04 missing mobile
      (r) => ({ ...r, email: null }), // R-05 missing email
      (r) => ({ ...r, barangay: '' }), // R-06 incomplete address
      (r) => ({ ...r, yearLevel: null }), // R-07 incomplete academic placement
      (r) => ({ ...r, semester: '' }), // R-08 missing term
      (r) => ({ ...r, birthdate: '2010-05-10', guardianName: null, guardianContact: null }), // R-09 minor without guardian
      (r) => ({ ...r, enrollmentType: 'TRANSFEREE', previousSchool: null }), // R-10 transferee without previous school
      (r) => {
        const cl = new Map(r.checklist);
        cl.set(enrollForm.id, { status: 'PENDING', rejectionReason: null });
        return { ...r, checklist: cl };
      }, // R-11 pending required doc
      (r) => {
        const cl = new Map(r.checklist);
        cl.set(form138.id, { status: 'SUBMITTED', rejectionReason: null });
        return { ...r, enrollmentType: 'NEW', yearLevel: 1, checklist: cl };
      }, // R-12 unverified required doc
      (r) => ({ ...r, email: 'invalid-email-format' }), // R-18 bad email
      (r) => ({ ...r, contactNumber: '0917-123-456' }), // R-19 bad PH mobile
      (r) => ({ ...r, guardianContact: '12345' }), // R-20 bad guardian mobile
      (r) => ({ ...r, birthdate: '2029-01-15' }), // R-21 future birthdate
      (r) => ({ ...r, birthdate: '2015-04-01' }), // R-22 age < 15
      (r) => ({ ...r, academicYear: '2026-2028' }), // R-23 bad AY
      (r) => ({ ...r, enrollmentType: 'NEW', yearLevel: 3 }), // R-26 new student not in 1st yr
      (r) => ({ ...r, programId: phasedOut.id, program: phasedOut }), // R-28 phased-out program
      (r) => ({ ...r, programId: null, program: null, section: '2A' }), // R-29 section without program
      (r) => ({ ...r, programId: bsf.id, program: bsf, campusId: talisay.id, campus: talisay }), // R-30 campus mismatch
    ];

    // 94 single-record error cases + 6 duplicate records (3 pairs: R-14, R-15, R-16) = 100 error records
    for (let i = 0; i < 94; i++) {
      const id = 101 + i;
      const base = makeCleanRecord(id, ref);
      const mutated = errorMutations[i % errorMutations.length](base);
      dataset.push({ record: mutated, expectError: true });
    }

    // Pair 1 (ids 195, 196): duplicate student number (R-14)
    const d1a = makeCleanRecord(195, ref);
    const d1b = { ...makeCleanRecord(196, ref), studentNumber: d1a.studentNumber };
    // Pair 2 (ids 197, 198): exact name + birthdate duplicate (R-15)
    const d2a = { ...makeCleanRecord(197, ref), lastName: 'Evaluated', firstName: 'Carlos', birthdate: '2005-07-19' };
    const d2b = { ...makeCleanRecord(198, ref), lastName: 'Evaluated', firstName: 'Carlos', birthdate: '2005-07-19' };
    // Pair 3 (ids 199, 200): fuzzy name + same birthdate (R-16)
    const d3a = { ...makeCleanRecord(199, ref), lastName: 'Villanueva', firstName: 'Johnathan', birthdate: '2005-08-22' };
    const d3b = { ...makeCleanRecord(200, ref), lastName: 'Villanueva', firstName: 'Jhonathan', birthdate: '2005-08-22' };

    for (const rec of [d1a, d1b, d2a, d2b, d3a, d3b]) {
      dataset.push({ record: rec, expectError: true });
    }

    expect(dataset).toHaveLength(200);

    const ctx = buildContext({
      population: dataset.map((d) => d.record),
      requirements: ref.requirements,
      offerings: ref.offerings,
      today: TODAY,
    });

    let tp = 0;
    let fp = 0;
    let tn = 0;
    let fn = 0;

    for (const item of dataset) {
      const { findings } = evaluateStudent(item.record, ref.rules, ctx);
      const status = computeRecordStatus(findings);
      const predictedError = status !== 'COMPLETE';
      if (item.expectError && predictedError) tp++;
      else if (!item.expectError && predictedError) fp++;
      else if (!item.expectError && !predictedError) tn++;
      else fn++;
    }

    const accuracy = (tp + tn) / dataset.length;
    const precision = tp / (tp + fp);
    const recall = tp / (tp + fn);

    expect(tp).toBe(100);
    expect(tn).toBe(100);
    expect(fp).toBe(0);
    expect(fn).toBe(0);
    expect(accuracy).toBeGreaterThanOrEqual(0.95);
    expect(precision).toBeGreaterThanOrEqual(0.95);
    expect(recall).toBeGreaterThanOrEqual(0.95);
  });
});
