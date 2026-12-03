import { ageOn } from '../lib/dates.js';
import { ENROLLMENT_TYPE_LABELS, ENROLLMENT_STATUS_LABELS } from '../lib/constants.js';

/** Student fields that validation rules can reference, with human-readable labels. */
export const STUDENT_FIELDS = {
  studentNumber: 'Student number',
  lastName: 'Last name',
  firstName: 'First name',
  middleName: 'Middle name',
  suffix: 'Suffix',
  birthdate: 'Birthdate',
  sex: 'Sex',
  civilStatus: 'Civil status',
  contactNumber: 'Contact number',
  email: 'Email address',
  province: 'Province',
  city: 'City/Municipality',
  barangay: 'Barangay',
  streetAddress: 'Street address',
  guardianName: 'Guardian name',
  guardianContact: 'Guardian contact number',
  guardianRelationship: 'Guardian relationship',
  previousSchool: 'Previous school',
  programId: 'Program',
  yearLevel: 'Year level',
  section: 'Section',
  campusId: 'Campus',
  academicYear: 'Academic year',
  semester: 'Semester',
  enrollmentType: 'Enrollment type',
  enrollmentStatus: 'Enrollment status',
};

/** Values derived from other fields; usable in rule conditions. */
export const COMPUTED_FIELDS = {
  age: 'Age (computed from birthdate)',
};

export const ALL_CONDITION_FIELDS = { ...STUDENT_FIELDS, ...COMPUTED_FIELDS };

export function fieldLabel(field) {
  return ALL_CONDITION_FIELDS[field] || field;
}

export function isBlank(v) {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
}

export function getFieldValue(student, field, ctx) {
  if (field === 'age') return ageOn(student.birthdate, ctx.today);
  return student[field];
}

/** Human-friendly rendering of a field value for messages. */
export function displayValue(student, field, ctx) {
  const v = getFieldValue(student, field, ctx);
  if (isBlank(v)) return 'Unknown';
  if (field === 'programId') return student.program ? student.program.code : String(v);
  if (field === 'campusId') return student.campus ? student.campus.name : String(v);
  if (field === 'enrollmentType') return ENROLLMENT_TYPE_LABELS[v] || v;
  if (field === 'enrollmentStatus') return ENROLLMENT_STATUS_LABELS[v] || v;
  return String(v);
}

export function joinLabels(fields) {
  const labels = fields.map(fieldLabel);
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

export function fullName(s) {
  const parts = [s.firstName, s.middleName ? `${s.middleName.trim().charAt(0)}.` : null, s.lastName, s.suffix];
  const name = parts.filter((p) => !isBlank(p)).join(' ');
  return name || '(no name)';
}
