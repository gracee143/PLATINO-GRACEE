// Rule type implementations. A ValidationRule row in the database picks one of these types
// and supplies `params`. Each evaluate() is a pure function of (student, params, ctx) and
// returns { outcome: 'PASS' | 'FAIL' | 'UNKNOWN' | 'NA', findings?: [{ key, vars, detail }], note? }.
//
// UNKNOWN means the rule could not be evaluated because information is missing - missing data
// is never silently treated as a pass. NA means the rule does not apply to this record.

import { ENROLLMENT_TYPES, ENROLLMENT_TYPE_LABELS } from '../lib/constants.js';
import { isValidIsoDate, ageOn } from '../lib/dates.js';
import {
  STUDENT_FIELDS,
  ALL_CONDITION_FIELDS,
  isBlank,
  getFieldValue,
  fieldLabel,
  joinLabels,
  fullName,
  displayValue,
} from './fields.js';
import { normText, nameSimilarity } from './similarity.js';

const pass = (note) => ({ outcome: 'PASS', note });
const na = (note) => ({ outcome: 'NA', note });
const unknown = (note) => ({ outcome: 'UNKNOWN', note });
const fail = (findings) => ({ outcome: 'FAIL', findings });

const etLabel = (et) => ENROLLMENT_TYPE_LABELS[et] || et || 'Unknown';

export const CONDITION_OPS = {
  eq: 'equals',
  neq: 'does not equal',
  lt: 'is less than',
  lte: 'is at most',
  gt: 'is greater than',
  gte: 'is at least',
  in: 'is one of',
};

function compare(actual, op, expected) {
  const num = (x) => (typeof x === 'number' ? x : Number(x));
  switch (op) {
    case 'eq':
      return String(actual) === String(expected);
    case 'neq':
      return String(actual) !== String(expected);
    case 'lt':
      return num(actual) < num(expected);
    case 'lte':
      return num(actual) <= num(expected);
    case 'gt':
      return num(actual) > num(expected);
    case 'gte':
      return num(actual) >= num(expected);
    case 'in': {
      const list = Array.isArray(expected) ? expected : String(expected).split(',').map((x) => x.trim());
      return list.map(String).includes(String(actual));
    }
    default:
      return false;
  }
}

/** Requirements from the catalogue that apply to this student (by enrollment type and program). */
export function applicableRequirements(requirements, student) {
  return requirements.filter(
    (r) =>
      r.active &&
      (r.enrollmentTypes.length === 0 || r.enrollmentTypes.includes(student.enrollmentType)) &&
      (r.programIds.length === 0 || (student.programId != null && r.programIds.includes(student.programId))),
  );
}

function checklistStatus(student, requirementId) {
  const item = student.checklist?.get(requirementId);
  return item || { status: 'PENDING' };
}

function duplicateFindings(student, others, ctx, extraVars = () => ({})) {
  return others
    .filter((o) => o.id !== student.id && !ctx.isNotDuplicate(student.id, o.id))
    .map((o) => ({
      key: `S${o.id}`,
      vars: {
        otherStudentNumber: o.studentNumber || 'Unknown',
        otherName: fullName(o),
        studentNumber: student.studentNumber || 'Unknown',
        ...extraVars(o),
      },
      detail: { otherStudentId: o.id },
    }));
}

export const RULE_TYPES = {
  REQUIRED_FIELD: {
    label: 'Required field(s)',
    description: 'Fails when any of the selected fields has no value.',
    defaultCategory: 'COMPLETENESS',
    params: [{ name: 'fields', label: 'Fields that must have a value', kind: 'fields', required: true }],
    variables: ['fields'],
    evaluate(s, p, ctx) {
      const missing = p.fields.filter((f) => isBlank(getFieldValue(s, f, ctx)));
      if (!missing.length) return pass();
      return fail([{ key: '', vars: { fields: joinLabels(missing) } }]);
    },
  },

  CONDITIONAL_REQUIRED: {
    label: 'Conditionally required field(s)',
    description: 'When the condition holds (e.g. age < 18, or enrollment type = Transferee), the selected fields must have a value.',
    defaultCategory: 'COMPLETENESS',
    params: [
      { name: 'condition', label: 'Condition', kind: 'condition', required: true },
      { name: 'fields', label: 'Fields required when the condition holds', kind: 'fields', required: true },
    ],
    variables: ['fields', 'conditionField', 'conditionValue', 'actualValue'],
    evaluate(s, p, ctx) {
      const { field, op, value } = p.condition;
      const actual = getFieldValue(s, field, ctx);
      if (isBlank(actual)) return unknown(`${fieldLabel(field)} is unknown, so the condition cannot be checked.`);
      if (!compare(actual, op, value)) return na('Condition does not apply to this record.');
      const missing = p.fields.filter((f) => isBlank(getFieldValue(s, f, ctx)));
      if (!missing.length) return pass();
      return fail([
        {
          key: '',
          vars: {
            fields: joinLabels(missing),
            conditionField: fieldLabel(field),
            conditionValue: Array.isArray(value) ? value.join(', ') : String(value),
            actualValue: field === 'enrollmentType' ? etLabel(actual) : String(actual),
          },
        },
      ]);
    },
  },

  FORMAT_REGEX: {
    label: 'Format check (pattern)',
    description: 'The field value must match a regular expression. Optional fields are skipped when empty.',
    defaultCategory: 'FORMAT',
    params: [
      { name: 'field', label: 'Field', kind: 'field', required: true },
      { name: 'pattern', label: 'Regular expression', kind: 'regex', required: true },
      { name: 'example', label: 'Example of a valid value', kind: 'text' },
      { name: 'optional', label: 'Field is optional (skip when empty)', kind: 'boolean' },
    ],
    variables: ['field', 'value', 'example'],
    evaluate(s, p, ctx) {
      const v = getFieldValue(s, p.field, ctx);
      if (isBlank(v)) {
        return p.optional ? na(`${fieldLabel(p.field)} is optional and not provided.`) : unknown(`${fieldLabel(p.field)} is unknown.`);
      }
      const re = new RegExp(p.pattern);
      if (re.test(String(v).trim())) return pass();
      return fail([{ key: '', vars: { field: fieldLabel(p.field), value: String(v), example: p.example || '' } }]);
    },
  },

  DATE_NOT_FUTURE: {
    label: 'Valid date, not in the future',
    description: 'The date field must be a real calendar date that is not later than today.',
    defaultCategory: 'FORMAT',
    params: [{ name: 'field', label: 'Date field', kind: 'field', required: true }],
    variables: ['field', 'value', 'today'],
    evaluate(s, p, ctx) {
      const v = getFieldValue(s, p.field, ctx);
      if (isBlank(v)) return unknown(`${fieldLabel(p.field)} is unknown.`);
      if (!isValidIsoDate(String(v))) {
        return fail([{ key: 'invalid', vars: { field: fieldLabel(p.field), value: String(v), today: ctx.today } }]);
      }
      if (String(v) > ctx.today) {
        return fail([{ key: 'future', vars: { field: fieldLabel(p.field), value: String(v), today: ctx.today } }]);
      }
      return pass();
    },
  },

  AGE_RANGE: {
    label: 'Plausible age range',
    description: 'Age computed from birthdate must be within the range. Future-dated birthdates are left to the date rule.',
    defaultCategory: 'CONSISTENCY',
    params: [
      { name: 'min', label: 'Minimum age', kind: 'number', required: true },
      { name: 'max', label: 'Maximum age', kind: 'number', required: true },
    ],
    variables: ['age', 'min', 'max', 'value'],
    evaluate(s, p, ctx) {
      if (isBlank(s.birthdate)) return unknown('Birthdate is unknown, so age cannot be checked.');
      if (!isValidIsoDate(s.birthdate)) return unknown('Birthdate is not a valid date.');
      if (s.birthdate > ctx.today) return na('Birthdate is in the future (handled by the birthdate rule).');
      const age = ageOn(s.birthdate, ctx.today);
      if (age >= p.min && age <= p.max) return pass();
      return fail([{ key: '', vars: { age, min: p.min, max: p.max, value: s.birthdate } }]);
    },
  },

  ACADEMIC_YEAR_FORMAT: {
    label: 'Academic year format (YYYY-YYYY)',
    description: 'Academic year must be two consecutive years, e.g. 2026-2027.',
    defaultCategory: 'FORMAT',
    params: [],
    variables: ['value'],
    evaluate(s) {
      const v = s.academicYear;
      if (isBlank(v)) return unknown('Academic year is unknown.');
      const m = /^(\d{4})-(\d{4})$/.exec(String(v).trim());
      if (m && Number(m[2]) === Number(m[1]) + 1) return pass();
      return fail([{ key: '', vars: { value: String(v) } }]);
    },
  },

  ALLOWED_VALUES: {
    label: 'Allowed values',
    description: 'The field must contain one of the listed values.',
    defaultCategory: 'FORMAT',
    params: [
      { name: 'field', label: 'Field', kind: 'field', required: true },
      { name: 'values', label: 'Allowed values', kind: 'list', required: true },
      { name: 'optional', label: 'Field is optional (skip when empty)', kind: 'boolean' },
    ],
    variables: ['field', 'value', 'allowed'],
    evaluate(s, p, ctx) {
      const v = getFieldValue(s, p.field, ctx);
      if (isBlank(v)) {
        return p.optional ? na(`${fieldLabel(p.field)} is optional and not provided.`) : unknown(`${fieldLabel(p.field)} is unknown.`);
      }
      if (p.values.map(String).includes(String(v).trim())) return pass();
      return fail([{ key: '', vars: { field: fieldLabel(p.field), value: String(v), allowed: p.values.join(', ') } }]);
    },
  },

  YEAR_LEVEL_FOR_ENROLLMENT_TYPE: {
    label: 'Year level consistent with enrollment type',
    description: 'Students of the selected enrollment type may only be in the listed year levels.',
    defaultCategory: 'CONSISTENCY',
    params: [
      { name: 'enrollmentType', label: 'Enrollment type', kind: 'enrollmentType', required: true },
      { name: 'allowedYearLevels', label: 'Allowed year levels', kind: 'intList', required: true },
    ],
    variables: ['enrollmentType', 'yearLevel', 'allowed'],
    evaluate(s, p) {
      if (isBlank(s.enrollmentType)) return unknown('Enrollment type is unknown.');
      if (s.enrollmentType !== p.enrollmentType) return na('Rule applies to a different enrollment type.');
      if (isBlank(s.yearLevel)) return unknown('Year level is unknown.');
      if (p.allowedYearLevels.map(Number).includes(Number(s.yearLevel))) return pass();
      return fail([
        {
          key: '',
          vars: {
            enrollmentType: etLabel(s.enrollmentType),
            yearLevel: s.yearLevel,
            allowed: p.allowedYearLevels.join(' or '),
          },
        },
      ]);
    },
  },

  YEAR_LEVEL_WITHIN_PROGRAM: {
    label: 'Year level within program duration',
    description: "Year level must be between 1 and the program's duration in years.",
    defaultCategory: 'CONSISTENCY',
    params: [],
    variables: ['yearLevel', 'program', 'maxYear'],
    evaluate(s) {
      if (!s.program) return unknown('Program is unknown.');
      if (isBlank(s.yearLevel)) return unknown('Year level is unknown.');
      const y = Number(s.yearLevel);
      if (y >= 1 && y <= s.program.durationYears) return pass();
      return fail([{ key: '', vars: { yearLevel: s.yearLevel, program: s.program.code, maxYear: s.program.durationYears } }]);
    },
  },

  VALID_PROGRAM: {
    label: 'Program is valid and currently offered',
    description: 'The program must exist in the program list and be active (not phased out).',
    defaultCategory: 'CONSISTENCY',
    params: [],
    variables: ['program'],
    evaluate(s) {
      if (isBlank(s.programId)) return unknown('Program is unknown.');
      if (!s.program) return fail([{ key: 'missing', vars: { program: String(s.programId) } }]);
      if (s.program.active) return pass();
      return fail([{ key: 'inactive', vars: { program: `${s.program.code} - ${s.program.name}` } }]);
    },
  },

  SECTION_REQUIRES_PROGRAM: {
    label: 'Section requires a program',
    description: 'A section cannot be assigned unless the record has a program.',
    defaultCategory: 'CONSISTENCY',
    params: [],
    variables: ['section'],
    evaluate(s) {
      if (isBlank(s.section)) return na('No section assigned.');
      if (!isBlank(s.programId)) return pass();
      return fail([{ key: '', vars: { section: s.section } }]);
    },
  },

  CAMPUS_OFFERS_PROGRAM: {
    label: 'Campus offers the program',
    description: 'The program must be offered at the student’s campus (see Settings → Programs).',
    defaultCategory: 'CONSISTENCY',
    params: [],
    variables: ['program', 'campus'],
    evaluate(s, p, ctx) {
      if (!s.program) return unknown('Program is unknown.');
      if (!s.campus) return unknown('Campus is unknown.');
      if (ctx.offerings.has(`${s.program.id}:${s.campus.id}`)) return pass();
      return fail([{ key: '', vars: { program: s.program.code, campus: s.campus.name } }]);
    },
  },

  REQUIRED_DOCUMENTS_SUBMITTED: {
    label: 'Required documents submitted',
    description: 'Every required document that applies to the student must be submitted (not pending or rejected). One finding per document.',
    defaultCategory: 'COMPLETENESS',
    params: [],
    variables: ['requirement', 'enrollmentType', 'problem'],
    evaluate(s, p, ctx) {
      if (isBlank(s.enrollmentType)) return unknown('Enrollment type is unknown, so required documents cannot be determined.');
      const reqs = applicableRequirements(ctx.requirements, s).filter((r) => r.isRequired);
      const findings = [];
      for (const r of reqs) {
        const item = checklistStatus(s, r.id);
        if (item.status === 'PENDING' || item.status === 'REJECTED') {
          findings.push({
            key: r.code,
            vars: {
              requirement: r.name,
              enrollmentType: etLabel(s.enrollmentType),
              problem:
                item.status === 'REJECTED'
                  ? `the submitted copy was rejected${item.rejectionReason ? ` (${item.rejectionReason})` : ''}`
                  : 'has not been submitted',
            },
            detail: { requirementId: r.id, requirementCode: r.code },
          });
        }
      }
      return findings.length ? fail(findings) : pass();
    },
  },

  REQUIRED_DOCUMENTS_VERIFIED: {
    label: 'Required documents verified',
    description: 'Submitted required documents must be verified by the Registrar’s Office. One finding per document awaiting verification.',
    defaultCategory: 'COMPLETENESS',
    params: [],
    variables: ['requirement', 'enrollmentType'],
    evaluate(s, p, ctx) {
      if (isBlank(s.enrollmentType)) return unknown('Enrollment type is unknown, so required documents cannot be determined.');
      const reqs = applicableRequirements(ctx.requirements, s).filter((r) => r.isRequired);
      const findings = reqs
        .filter((r) => checklistStatus(s, r.id).status === 'SUBMITTED')
        .map((r) => ({
          key: r.code,
          vars: { requirement: r.name, enrollmentType: etLabel(s.enrollmentType) },
          detail: { requirementId: r.id, requirementCode: r.code },
        }));
      return findings.length ? fail(findings) : pass();
    },
  },

  OPTIONAL_DOCUMENTS_SUBMITTED: {
    label: 'Optional documents submitted (advisory)',
    description: 'Lists optional documents that have not been submitted. Assessed separately from required items.',
    defaultCategory: 'COMPLETENESS',
    params: [],
    variables: ['requirement'],
    evaluate(s, p, ctx) {
      if (isBlank(s.enrollmentType)) return unknown('Enrollment type is unknown.');
      const reqs = applicableRequirements(ctx.requirements, s).filter((r) => !r.isRequired);
      if (!reqs.length) return na('No optional documents apply.');
      const findings = reqs
        .filter((r) => ['PENDING', 'REJECTED'].includes(checklistStatus(s, r.id).status))
        .map((r) => ({ key: r.code, vars: { requirement: r.name }, detail: { requirementId: r.id, requirementCode: r.code } }));
      return findings.length ? fail(findings) : pass();
    },
  },

  DUPLICATE_STUDENT_NUMBER: {
    label: 'Duplicate student number',
    description: 'No two active records may share the same student number.',
    defaultCategory: 'DUPLICATE',
    params: [],
    variables: ['studentNumber', 'otherStudentNumber', 'otherName'],
    evaluate(s, p, ctx) {
      if (isBlank(s.studentNumber)) return unknown('Student number is unknown.');
      const others = ctx.dup.byNumber.get(normText(s.studentNumber)) || [];
      const findings = duplicateFindings(s, others, ctx);
      return findings.length ? fail(findings) : pass();
    },
  },

  DUPLICATE_IDENTITY: {
    label: 'Same name and birthdate',
    description: 'Flags another active record with the same last name, first name and birthdate (case-insensitive).',
    defaultCategory: 'DUPLICATE',
    params: [],
    variables: ['otherStudentNumber', 'otherName', 'birthdate'],
    evaluate(s, p, ctx) {
      if (isBlank(s.lastName) || isBlank(s.firstName) || isBlank(s.birthdate)) {
        return unknown('Name or birthdate is unknown, so identity duplicates cannot be checked.');
      }
      const others = ctx.dup.byIdentity.get(identityKey(s)) || [];
      const findings = duplicateFindings(s, others, ctx, () => ({ birthdate: s.birthdate }));
      return findings.length ? fail(findings) : pass();
    },
  },

  DUPLICATE_FUZZY_NAME: {
    label: 'Similar name and same birthdate',
    description: 'Flags records with the same birthdate whose names are very similar (Jaro-Winkler similarity at or above the threshold), e.g. “Jhon” vs “John”. Exact matches are left to the identity rule.',
    defaultCategory: 'DUPLICATE',
    params: [{ name: 'threshold', label: 'Similarity threshold (0.80-0.99)', kind: 'number', required: true }],
    variables: ['otherStudentNumber', 'otherName', 'similarity'],
    evaluate(s, p, ctx) {
      if (isBlank(s.lastName) || isBlank(s.firstName) || isBlank(s.birthdate)) {
        return unknown('Name or birthdate is unknown, so similar-name duplicates cannot be checked.');
      }
      const sameDay = ctx.dup.byBirthdate.get(s.birthdate) || [];
      const myKey = identityKey(s);
      const candidates = sameDay.filter((o) => o.id !== s.id && identityKey(o) !== myKey);
      const scored = candidates
        .map((o) => ({ o, sim: nameSimilarity(s, o) }))
        .filter((x) => x.sim >= Number(p.threshold));
      const simById = new Map(scored.map((x) => [x.o.id, x.sim]));
      const findings = duplicateFindings(
        s,
        scored.map((x) => x.o),
        ctx,
        (o) => ({ similarity: `${Math.round(simById.get(o.id) * 100)}%` }),
      );
      return findings.length ? fail(findings) : pass();
    },
  },

  DUPLICATE_FIELD: {
    label: 'Value shared with another record',
    description: 'Flags other active records that have exactly the same value in the selected field (e.g. email).',
    defaultCategory: 'DUPLICATE',
    params: [{ name: 'field', label: 'Field', kind: 'field', required: true }],
    variables: ['field', 'value', 'otherStudentNumber', 'otherName'],
    evaluate(s, p, ctx) {
      const v = s[p.field];
      if (isBlank(v)) return unknown(`${fieldLabel(p.field)} is unknown.`);
      const others = ctx.dup.fieldIndex(p.field).get(normText(v)) || [];
      const findings = duplicateFindings(s, others, ctx, () => ({ field: fieldLabel(p.field), value: String(v) }));
      return findings.length ? fail(findings) : pass();
    },
  },
};

export function identityKey(s) {
  return `${normText(s.lastName)}|${normText(s.firstName)}|${s.birthdate || ''}`;
}

/** Validates and normalises rule params against the type's parameter schema. Throws Error with a readable message. */
export function normalizeParams(type, raw) {
  const def = RULE_TYPES[type];
  if (!def) throw new Error(`Unknown rule type "${type}".`);
  const input = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const prm of def.params) {
    let v = input[prm.name];
    const missing = v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
    if (missing) {
      if (prm.required) throw new Error(`"${prm.label}" is required.`);
      if (prm.kind === 'boolean') out[prm.name] = false;
      continue;
    }
    switch (prm.kind) {
      case 'field':
        if (!STUDENT_FIELDS[v]) throw new Error(`"${prm.label}": unknown field "${v}".`);
        out[prm.name] = v;
        break;
      case 'fields':
        if (!Array.isArray(v)) v = String(v).split(',').map((x) => x.trim());
        for (const f of v) if (!STUDENT_FIELDS[f]) throw new Error(`"${prm.label}": unknown field "${f}".`);
        out[prm.name] = [...new Set(v)];
        break;
      case 'number': {
        const n = Number(v);
        if (!Number.isFinite(n)) throw new Error(`"${prm.label}" must be a number.`);
        out[prm.name] = n;
        break;
      }
      case 'regex':
        try {
          new RegExp(String(v));
        } catch {
          throw new Error(`"${prm.label}" is not a valid regular expression.`);
        }
        out[prm.name] = String(v);
        break;
      case 'text':
        out[prm.name] = String(v);
        break;
      case 'boolean':
        out[prm.name] = v === true || v === 'true';
        break;
      case 'list':
        if (!Array.isArray(v)) v = String(v).split(',');
        out[prm.name] = v.map((x) => String(x).trim()).filter(Boolean);
        if (prm.required && !out[prm.name].length) throw new Error(`"${prm.label}" is required.`);
        break;
      case 'intList': {
        if (!Array.isArray(v)) v = String(v).split(',');
        const ints = v.map((x) => Number.parseInt(String(x).trim(), 10));
        if (ints.some((n) => !Number.isInteger(n))) throw new Error(`"${prm.label}" must be a list of whole numbers.`);
        out[prm.name] = ints;
        break;
      }
      case 'enrollmentType':
        if (!ENROLLMENT_TYPES.includes(v)) throw new Error(`"${prm.label}" must be one of ${ENROLLMENT_TYPES.join(', ')}.`);
        out[prm.name] = v;
        break;
      case 'condition': {
        const { field, op, value } = v || {};
        if (!ALL_CONDITION_FIELDS[field]) throw new Error('Condition: choose a valid field.');
        if (!CONDITION_OPS[op]) throw new Error('Condition: choose a valid operator.');
        if (value === undefined || value === null || String(value).trim() === '') throw new Error('Condition: a value is required.');
        const cleanVal = typeof value === 'string' ? value.trim() : value;
        if (['lt', 'lte', 'gt', 'gte'].includes(op) && !Number.isFinite(Number(cleanVal))) {
          throw new Error('Condition: a numeric value is required for this comparison.');
        }
        out[prm.name] = { field, op, value: cleanVal };
        break;
      }
      default:
        out[prm.name] = v;
    }
  }
  if (type === 'DUPLICATE_FUZZY_NAME' && (out.threshold < 0.5 || out.threshold > 1)) {
    throw new Error('Similarity threshold must be between 0.5 and 1.');
  }
  if (type === 'AGE_RANGE' && out.min > out.max) throw new Error('Minimum age cannot exceed maximum age.');
  return out;
}

/** Public description of the rule types (for the admin rule editor). */
export function describeRuleTypes() {
  return Object.entries(RULE_TYPES).map(([key, d]) => ({
    key,
    label: d.label,
    description: d.description,
    defaultCategory: d.defaultCategory,
    params: d.params,
    variables: d.variables,
  }));
}

export { displayValue };
