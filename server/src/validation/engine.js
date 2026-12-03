// Pure validation engine: no database access. The service layer loads data, then calls
// buildContext() and evaluateStudent(). This keeps every rule unit-testable.

import { RULE_TYPES, identityKey } from './ruleTypes.js';
import { normText } from './similarity.js';
import { todayIso } from '../lib/dates.js';

const safeJson = (s, fallback) => {
  if (s === null || s === undefined) return fallback;
  if (typeof s !== 'string') return s;
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
};

/** Converts a ValidationRule database row into the shape the engine uses. */
export function parseRule(row) {
  return {
    ...row,
    params: safeJson(row.params, {}),
    enrollmentTypes: safeJson(row.enrollmentTypes, []),
  };
}

/** Converts a Requirement database row into the shape the engine uses. */
export function parseRequirement(row) {
  return {
    ...row,
    enrollmentTypes: safeJson(row.enrollmentTypes, []),
    programIds: safeJson(row.programIds, []).map(Number),
  };
}

/** Replaces {placeholders} in a message template. Unknown placeholders are left visible. */
export function fillTemplate(template, vars) {
  return String(template || '').replace(/\{(\w+)\}/g, (m, k) =>
    vars[k] === undefined || vars[k] === null || vars[k] === '' ? m : String(vars[k]),
  );
}

export const pairKey = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);

/**
 * Builds the evaluation context.
 * @param {object} data
 * @param {Array} data.population   minimal records of all active students (for duplicate checks)
 * @param {Array} data.requirements parsed requirement catalogue
 * @param {Array} data.offerings    [{programId, campusId}]
 * @param {Array} data.notDuplicatePairs [[aId, bId]] pairs reviewed as "not a duplicate"
 * @param {string} [data.today]     ISO date
 */
export function buildContext({ population = [], requirements = [], offerings = [], notDuplicatePairs = [], today } = {}) {
  const push = (map, key, rec) => {
    if (!key) return;
    const list = map.get(key);
    if (list) list.push(rec);
    else map.set(key, [rec]);
  };
  const byNumber = new Map();
  const byIdentity = new Map();
  const byBirthdate = new Map();
  for (const rec of population) {
    push(byNumber, normText(rec.studentNumber), rec);
    if (rec.lastName && rec.firstName && rec.birthdate) push(byIdentity, identityKey(rec), rec);
    if (rec.birthdate) push(byBirthdate, rec.birthdate, rec);
  }
  const fieldIndexes = new Map();
  const fieldIndex = (field) => {
    if (!fieldIndexes.has(field)) {
      const m = new Map();
      for (const rec of population) push(m, normText(rec[field]), rec);
      fieldIndexes.set(field, m);
    }
    return fieldIndexes.get(field);
  };
  const notDup = new Set(notDuplicatePairs.map(([a, b]) => pairKey(a, b)));
  return {
    today: today || todayIso(),
    requirements,
    offerings: new Set(offerings.map((o) => `${o.programId}:${o.campusId}`)),
    dup: { byNumber, byIdentity, byBirthdate, fieldIndex },
    isNotDuplicate: (a, b) => notDup.has(pairKey(a, b)),
  };
}

/**
 * Evaluates every enabled rule against one student.
 * @param {object} student normalised student: scalar fields + program, campus, checklist (Map requirementId -> {status, rejectionReason})
 * @returns {{ results: Array, findings: Array }}
 */
export function evaluateStudent(student, rules, ctx) {
  const results = [];
  const findings = [];
  for (const rule of rules) {
    if (!rule.enabled) continue;
    const base = {
      ruleId: rule.id,
      ruleCode: rule.code,
      ruleName: rule.name,
      category: rule.category,
      severity: rule.severity,
      statusEffect: rule.statusEffect,
    };
    const def = RULE_TYPES[rule.type];
    if (!def) {
      results.push({ ...base, outcome: 'ERROR', note: `Unknown rule type "${rule.type}".`, findings: [] });
      continue;
    }
    if (rule.enrollmentTypes?.length && !rule.enrollmentTypes.includes(student.enrollmentType)) {
      results.push({ ...base, outcome: 'NA', note: 'Rule does not apply to this enrollment type.', findings: [] });
      continue;
    }
    let r;
    try {
      r = def.evaluate(student, rule.params || {}, ctx);
    } catch (err) {
      r = { outcome: 'ERROR', note: `Rule could not be evaluated: ${err.message}` };
    }
    const ruleFindings = (r.findings || []).map((f) => {
      const vars = f.vars || {};
      return {
        ...base,
        fingerprint: `${rule.code}|${f.key || ''}`,
        message: fillTemplate(rule.messageTemplate, vars),
        guidance: fillTemplate(rule.guidanceTemplate, vars),
        detail: f.detail || {},
      };
    });
    findings.push(...ruleFindings);
    results.push({ ...base, outcome: r.outcome, note: r.note || null, findings: ruleFindings });
  }
  return { results, findings };
}

/**
 * Record status from the effective (non-dismissed) findings.
 * Priority: FLAGGED > INCOMPLETE > FOR_VERIFICATION > COMPLETE. ADVISORY findings never change status.
 */
export function computeRecordStatus(findings) {
  const effects = new Set(findings.map((f) => f.statusEffect));
  if (effects.has('FLAGGED')) return 'FLAGGED';
  if (effects.has('INCOMPLETE')) return 'INCOMPLETE';
  if (effects.has('FOR_VERIFICATION')) return 'FOR_VERIFICATION';
  return 'COMPLETE';
}
