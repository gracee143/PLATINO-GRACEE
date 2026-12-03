export const ROLES = {
  ADMIN: 'ADMIN',
  REGISTRAR: 'REGISTRAR',
  FACULTY: 'FACULTY',
  STUDENT: 'STUDENT',
};
export const ROLE_LABELS = {
  ADMIN: 'System Administrator',
  REGISTRAR: 'Registrar Staff',
  FACULTY: 'Faculty',
  STUDENT: 'Student',
};

export const ENROLLMENT_TYPES = ['NEW', 'TRANSFEREE', 'RETURNEE', 'CONTINUING'];
export const ENROLLMENT_TYPE_LABELS = {
  NEW: 'New',
  TRANSFEREE: 'Transferee',
  RETURNEE: 'Returnee',
  CONTINUING: 'Continuing',
};

export const ENROLLMENT_STATUSES = ['PENDING', 'ENROLLED', 'NOT_ENROLLED', 'ON_LEAVE', 'DROPPED', 'GRADUATED'];
export const ENROLLMENT_STATUS_LABELS = {
  PENDING: 'Pending Enrollment',
  ENROLLED: 'Enrolled',
  NOT_ENROLLED: 'Not Enrolled',
  ON_LEAVE: 'On Leave of Absence',
  DROPPED: 'Dropped',
  GRADUATED: 'Graduated',
};

export const RECORD_STATUSES = ['COMPLETE', 'INCOMPLETE', 'FOR_VERIFICATION', 'FLAGGED'];
export const RECORD_STATUS_LABELS = {
  COMPLETE: 'Complete',
  INCOMPLETE: 'Incomplete',
  FOR_VERIFICATION: 'For Verification',
  FLAGGED: 'Flagged',
};

export const REQUIREMENT_STATUSES = ['PENDING', 'SUBMITTED', 'VERIFIED', 'REJECTED'];
export const REQUIREMENT_STATUS_LABELS = {
  PENDING: 'Pending',
  SUBMITTED: 'Submitted',
  VERIFIED: 'Verified',
  REJECTED: 'Rejected',
};

export const RULE_CATEGORIES = ['COMPLETENESS', 'DUPLICATE', 'FORMAT', 'CONSISTENCY'];
export const RULE_CATEGORY_LABELS = {
  COMPLETENESS: 'Completeness',
  DUPLICATE: 'Duplicates',
  FORMAT: 'Format',
  CONSISTENCY: 'Consistency',
};
export const SEVERITIES = ['HIGH', 'MEDIUM', 'LOW'];
export const STATUS_EFFECTS = ['FLAGGED', 'INCOMPLETE', 'FOR_VERIFICATION', 'ADVISORY'];
export const STATUS_EFFECT_LABELS = {
  FLAGGED: 'Flags the record',
  INCOMPLETE: 'Marks record Incomplete',
  FOR_VERIFICATION: 'Marks record For Verification',
  ADVISORY: 'Advisory only (no status change)',
};

export const SEX_VALUES = ['Male', 'Female'];
export const CIVIL_STATUS_VALUES = ['Single', 'Married', 'Widowed', 'Separated'];
export const SEMESTERS = ['1st Semester', '2nd Semester', 'Summer'];

export const FLAG_STATUSES = ['OPEN', 'RESOLVED', 'DISMISSED'];

export const STAFF_ROLES = [ROLES.ADMIN, ROLES.REGISTRAR];
