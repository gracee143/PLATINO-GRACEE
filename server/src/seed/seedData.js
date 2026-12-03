// Static reference data for the seeder. Campus/program offerings are sample data
// and can be edited by the administrator in Settings.

export const CAMPUSES = [
  { code: 'TAL', name: 'Talisay', location: 'Talisay City, Negros Occidental' },
  { code: 'ALJ', name: 'Alijis', location: 'Brgy. Alijis, Bacolod City, Negros Occidental' },
  { code: 'FT', name: 'Fortune Towne', location: 'Fortune Towne, Bacolod City, Negros Occidental' },
  { code: 'BIN', name: 'Binalbagan', location: 'Binalbagan, Negros Occidental' },
];

export const PROGRAMS = [
  { code: 'BSIS', name: 'Bachelor of Science in Information Systems', college: 'College of Computer Studies', durationYears: 4, campuses: ['ALJ', 'FT', 'BIN'] },
  { code: 'BSCS', name: 'Bachelor of Science in Computer Science', college: 'College of Computer Studies', durationYears: 4, campuses: ['ALJ'] },
  { code: 'BSIT', name: 'Bachelor of Science in Industrial Technology', college: 'College of Industrial Technology', durationYears: 4, campuses: ['TAL', 'ALJ'] },
  { code: 'BEED', name: 'Bachelor of Elementary Education', college: 'College of Education', durationYears: 4, campuses: ['TAL', 'BIN'] },
  { code: 'BSED', name: 'Bachelor of Secondary Education', college: 'College of Education', durationYears: 4, campuses: ['TAL'] },
  { code: 'BSF', name: 'Bachelor of Science in Fisheries', college: 'College of Fisheries', durationYears: 4, campuses: ['BIN'] },
  { code: 'BSCRIM', name: 'Bachelor of Science in Criminology', college: 'College of Criminal Justice Education', durationYears: 4, campuses: ['FT', 'BIN'] },
  { code: 'BSHM', name: 'Bachelor of Science in Hospitality Management', college: 'College of Business and Management', durationYears: 4, campuses: ['TAL', 'FT'] },
  { code: 'BSC', name: 'Bachelor of Science in Commerce (phased out)', college: 'College of Business and Management', durationYears: 4, campuses: ['FT'], active: false },
];

const ALL = [];
export const REQUIREMENTS = [
  { code: 'REQ-01', name: 'Form 138 / SHS Report Card', description: 'Original Senior High School report card (Form 138) with the principal’s signature.', isRequired: true, enrollmentTypes: ['NEW'] },
  { code: 'REQ-02', name: 'PSA Birth Certificate', description: 'Birth certificate issued by the Philippine Statistics Authority (PSA).', isRequired: true, enrollmentTypes: ['NEW', 'TRANSFEREE'] },
  { code: 'REQ-03', name: 'Certificate of Good Moral Character', description: 'Issued by the last school attended.', isRequired: true, enrollmentTypes: ['NEW', 'TRANSFEREE'] },
  { code: 'REQ-04', name: '2x2 ID Photos (2 pcs, white background)', description: 'Recent colored photos with name tag.', isRequired: true, enrollmentTypes: ['NEW', 'TRANSFEREE', 'RETURNEE'] },
  { code: 'REQ-05', name: 'Medical Certificate', description: 'Issued by a licensed physician or the CHMSU Health Services Unit.', isRequired: true, enrollmentTypes: ['NEW', 'TRANSFEREE'] },
  { code: 'REQ-06', name: 'CHMSU College Admission Test (CAT) Result', description: 'Admission test result slip from the Guidance and Admission Office.', isRequired: true, enrollmentTypes: ['NEW'] },
  { code: 'REQ-07', name: 'Transcript of Records', description: 'Official Transcript of Records (or certified true copy of grades) from the previous school.', isRequired: true, enrollmentTypes: ['TRANSFEREE'] },
  { code: 'REQ-08', name: 'Honorable Dismissal / Certificate of Transfer Credential', description: 'Issued by the registrar of the previous school.', isRequired: true, enrollmentTypes: ['TRANSFEREE'] },
  { code: 'REQ-09', name: 'Approved Readmission Slip', description: 'Readmission approved by the College Dean for students returning after a leave.', isRequired: true, enrollmentTypes: ['RETURNEE'] },
  { code: 'REQ-10', name: 'Clearance from Previous Semester', description: 'Signed student clearance for the last semester attended.', isRequired: true, enrollmentTypes: ['CONTINUING', 'RETURNEE'] },
  { code: 'REQ-11', name: 'Accomplished Enrollment Form', description: 'Enrollment/registration form for the current term, signed by the adviser.', isRequired: true, enrollmentTypes: ALL },
  { code: 'REQ-12', name: 'Drug Test Result', description: 'Required for Criminology students; result must be issued within the last 6 months.', isRequired: true, enrollmentTypes: ['NEW', 'TRANSFEREE'], programCodes: ['BSCRIM'] },
  { code: 'REQ-13', name: 'Barangay Certificate of Residency', description: 'Optional; used for local scholarship and statistics.', isRequired: false, enrollmentTypes: ['NEW'] },
  { code: 'REQ-14', name: 'Scholarship / Financial Assistance Documents', description: 'Optional; for students applying for scholarships or financial assistance.', isRequired: false, enrollmentTypes: ALL },
];

const MOBILE = '^09\\d{9}$';
const DUP_GUIDE = 'Open Duplicates to compare the two records side by side, then merge them if they are the same person or mark them as not duplicates.';

export const RULES = [
  { code: 'R-01', name: 'Student name is required', category: 'COMPLETENESS', type: 'REQUIRED_FIELD', params: { fields: ['lastName', 'firstName'] }, severity: 'HIGH', statusEffect: 'INCOMPLETE',
    messageTemplate: 'The record is missing the student’s {fields}.', guidanceTemplate: 'Enter the student’s {fields} exactly as written on the PSA Birth Certificate.' },
  { code: 'R-02', name: 'Birthdate is required', category: 'COMPLETENESS', type: 'REQUIRED_FIELD', params: { fields: ['birthdate'] }, severity: 'HIGH', statusEffect: 'INCOMPLETE',
    messageTemplate: 'The student’s birthdate is not recorded (Unknown).', guidanceTemplate: 'Enter the birthdate from the PSA Birth Certificate (format YYYY-MM-DD).' },
  { code: 'R-03', name: 'Sex is required', category: 'COMPLETENESS', type: 'REQUIRED_FIELD', params: { fields: ['sex'] }, severity: 'MEDIUM', statusEffect: 'INCOMPLETE',
    messageTemplate: 'The student’s sex is not recorded (Unknown).', guidanceTemplate: 'Record the sex as shown on the PSA Birth Certificate.' },
  { code: 'R-04', name: 'Contact number is required', category: 'COMPLETENESS', type: 'REQUIRED_FIELD', params: { fields: ['contactNumber'] }, severity: 'MEDIUM', statusEffect: 'INCOMPLETE',
    messageTemplate: 'No contact number is recorded, so the student cannot be reached about pending requirements.', guidanceTemplate: 'Ask the student for an active mobile number (09XXXXXXXXX) and update the record.' },
  { code: 'R-05', name: 'Email address is required', category: 'COMPLETENESS', type: 'REQUIRED_FIELD', params: { fields: ['email'] }, severity: 'MEDIUM', statusEffect: 'INCOMPLETE',
    messageTemplate: 'No email address is recorded, so email notifications cannot be sent.', guidanceTemplate: 'Ask the student for an active email address and update the record.' },
  { code: 'R-06', name: 'Home address is required', category: 'COMPLETENESS', type: 'REQUIRED_FIELD', params: { fields: ['province', 'city', 'barangay'] }, severity: 'MEDIUM', statusEffect: 'INCOMPLETE',
    messageTemplate: 'The home address is incomplete ({fields} not recorded).', guidanceTemplate: 'Complete the address using the student’s enrollment form or Barangay Certificate.' },
  { code: 'R-07', name: 'Academic placement is required', category: 'COMPLETENESS', type: 'REQUIRED_FIELD', params: { fields: ['programId', 'campusId', 'yearLevel'] }, severity: 'HIGH', statusEffect: 'INCOMPLETE',
    messageTemplate: 'Academic placement is incomplete ({fields} not recorded).', guidanceTemplate: 'Assign the program, campus and year level based on the student’s admission or enrollment form.' },
  { code: 'R-08', name: 'Term information is required', category: 'COMPLETENESS', type: 'REQUIRED_FIELD', params: { fields: ['academicYear', 'semester'] }, severity: 'MEDIUM', statusEffect: 'INCOMPLETE',
    messageTemplate: 'Term information is incomplete ({fields} not recorded).', guidanceTemplate: 'Set the academic year and semester of enrollment (e.g. 2026-2027, 1st Semester).' },
  { code: 'R-09', name: 'Guardian is required for minors', category: 'CONSISTENCY', type: 'CONDITIONAL_REQUIRED', params: { condition: { field: 'age', op: 'lt', value: 18 }, fields: ['guardianName', 'guardianContact'] }, severity: 'HIGH', statusEffect: 'INCOMPLETE',
    messageTemplate: 'The student is a minor ({actualValue} years old), but the following are not recorded: {fields}.', guidanceTemplate: 'Record the parent or guardian’s name and mobile number, as required for students under 18.' },
  { code: 'R-10', name: 'Previous school is required for transferees', category: 'COMPLETENESS', type: 'CONDITIONAL_REQUIRED', params: { condition: { field: 'enrollmentType', op: 'eq', value: 'TRANSFEREE' }, fields: ['previousSchool'] }, severity: 'MEDIUM', statusEffect: 'INCOMPLETE',
    messageTemplate: 'Transferee records must include the previous school, but {fields} is not recorded.', guidanceTemplate: 'Copy the previous school’s name from the Transcript of Records or Honorable Dismissal.' },
  { code: 'R-11', name: 'Required documents are submitted', category: 'COMPLETENESS', type: 'REQUIRED_DOCUMENTS_SUBMITTED', params: {}, severity: 'HIGH', statusEffect: 'INCOMPLETE',
    messageTemplate: '{requirement} is required for {enrollmentType} students but {problem}.', guidanceTemplate: 'Ask the student to submit {requirement} through the Student Portal, or upload the document on the student’s behalf from the Requirements tab.' },
  { code: 'R-12', name: 'Required documents are verified', category: 'COMPLETENESS', type: 'REQUIRED_DOCUMENTS_VERIFIED', params: {}, severity: 'MEDIUM', statusEffect: 'FOR_VERIFICATION',
    messageTemplate: '{requirement} is required for {enrollmentType} students but has not been verified.', guidanceTemplate: 'Open the uploaded copy in the Requirements tab and mark it as Verified, or reject it with a reason so the student can resubmit.' },
  { code: 'R-13', name: 'Optional documents (advisory)', category: 'COMPLETENESS', type: 'OPTIONAL_DOCUMENTS_SUBMITTED', params: {}, severity: 'LOW', statusEffect: 'ADVISORY',
    messageTemplate: 'Optional document not yet submitted: {requirement}.', guidanceTemplate: 'No action required. The student may submit it if it applies (e.g. for scholarship processing).' },
  { code: 'R-14', name: 'Student number must be unique', category: 'DUPLICATE', type: 'DUPLICATE_STUDENT_NUMBER', params: {}, severity: 'HIGH', statusEffect: 'FLAGGED',
    messageTemplate: 'Student number {studentNumber} is also assigned to another record: {otherName}.', guidanceTemplate: 'Compare both records in Duplicates. If they are the same person, merge them; if not, correct the student number of the wrongly numbered record.' },
  { code: 'R-15', name: 'Same name and birthdate as another record', category: 'DUPLICATE', type: 'DUPLICATE_IDENTITY', params: {}, severity: 'HIGH', statusEffect: 'FLAGGED',
    messageTemplate: 'Another record has the same name and birthdate ({birthdate}): {otherName}, {otherStudentNumber}.', guidanceTemplate: DUP_GUIDE },
  { code: 'R-16', name: 'Similar name and same birthdate as another record', category: 'DUPLICATE', type: 'DUPLICATE_FUZZY_NAME', params: { threshold: 0.9 }, severity: 'MEDIUM', statusEffect: 'FLAGGED',
    messageTemplate: 'Possible duplicate: {otherName} ({otherStudentNumber}) has the same birthdate and a very similar name ({similarity} match).', guidanceTemplate: DUP_GUIDE },
  { code: 'R-17', name: 'Email address shared with another record', category: 'DUPLICATE', type: 'DUPLICATE_FIELD', params: { field: 'email' }, severity: 'MEDIUM', statusEffect: 'FLAGGED',
    messageTemplate: 'The email address {value} is also used by {otherName} ({otherStudentNumber}).', guidanceTemplate: 'Confirm each student’s personal email address. If both records belong to one person, merge them in Duplicates.' },
  { code: 'R-18', name: 'Email address format', category: 'FORMAT', type: 'FORMAT_REGEX', params: { field: 'email', pattern: '^[^\\s@]+@[^\\s@]+\\.[A-Za-z]{2,}$', example: 'name@example.com' }, severity: 'MEDIUM', statusEffect: 'FLAGGED',
    messageTemplate: 'Email address "{value}" is not in a valid format (expected something like {example}).', guidanceTemplate: 'Verify the email address with the student and correct the typing error.' },
  { code: 'R-19', name: 'Philippine mobile number format', category: 'FORMAT', type: 'FORMAT_REGEX', params: { field: 'contactNumber', pattern: MOBILE, example: '09171234567' }, severity: 'MEDIUM', statusEffect: 'FLAGGED',
    messageTemplate: 'Contact number "{value}" is not a valid Philippine mobile number (11 digits starting with 09, e.g. {example}).', guidanceTemplate: 'Re-enter the number as 11 digits without spaces or dashes, e.g. 09171234567.' },
  { code: 'R-20', name: 'Guardian mobile number format', category: 'FORMAT', type: 'FORMAT_REGEX', params: { field: 'guardianContact', pattern: MOBILE, example: '09171234567', optional: true }, severity: 'LOW', statusEffect: 'FLAGGED',
    messageTemplate: 'Guardian contact number "{value}" is not a valid Philippine mobile number (e.g. {example}).', guidanceTemplate: 'Re-enter the guardian’s number as 11 digits without spaces or dashes, e.g. 09171234567.' },
  { code: 'R-21', name: 'Birthdate is a valid past date', category: 'FORMAT', type: 'DATE_NOT_FUTURE', params: { field: 'birthdate' }, severity: 'HIGH', statusEffect: 'FLAGGED',
    messageTemplate: 'Birthdate {value} is in the future or is not a real calendar date.', guidanceTemplate: 'Check the PSA Birth Certificate and re-enter the birthdate (YYYY-MM-DD).' },
  { code: 'R-22', name: 'Plausible age for a college student', category: 'CONSISTENCY', type: 'AGE_RANGE', params: { min: 15, max: 80 }, severity: 'HIGH', statusEffect: 'FLAGGED',
    messageTemplate: 'Birthdate {value} gives an age of {age}, outside the expected range of {min} to {max} for college students.', guidanceTemplate: 'Check the birth year against the PSA Birth Certificate for an encoding error.' },
  { code: 'R-23', name: 'Academic year format (YYYY-YYYY)', category: 'FORMAT', type: 'ACADEMIC_YEAR_FORMAT', params: {}, severity: 'MEDIUM', statusEffect: 'FLAGGED',
    messageTemplate: 'Academic year "{value}" must be two consecutive years in the format YYYY-YYYY (e.g. 2026-2027).', guidanceTemplate: 'Correct the academic year of enrollment.' },
  { code: 'R-24', name: 'Recognized value for sex', category: 'FORMAT', type: 'ALLOWED_VALUES', params: { field: 'sex', values: ['Male', 'Female'] }, severity: 'LOW', statusEffect: 'FLAGGED',
    messageTemplate: 'Sex "{value}" is not a recognized value ({allowed}).', guidanceTemplate: 'Select Male or Female as recorded on the PSA Birth Certificate.' },
  { code: 'R-25', name: 'Recognized semester', category: 'FORMAT', type: 'ALLOWED_VALUES', params: { field: 'semester', values: ['1st Semester', '2nd Semester', 'Summer'] }, severity: 'LOW', statusEffect: 'FLAGGED',
    messageTemplate: 'Semester "{value}" is not a recognized term ({allowed}).', guidanceTemplate: 'Select the correct semester (1st Semester, 2nd Semester or Summer).' },
  { code: 'R-26', name: 'New students must be in first year', category: 'CONSISTENCY', type: 'YEAR_LEVEL_FOR_ENROLLMENT_TYPE', params: { enrollmentType: 'NEW', allowedYearLevels: [1] }, severity: 'HIGH', statusEffect: 'FLAGGED',
    messageTemplate: '{enrollmentType} students must be in year level {allowed}, but this record shows year level {yearLevel}.', guidanceTemplate: 'Correct the year level, or change the enrollment type (e.g. Transferee or Continuing) if the student is not a freshman.' },
  { code: 'R-27', name: 'Year level within program duration', category: 'CONSISTENCY', type: 'YEAR_LEVEL_WITHIN_PROGRAM', params: {}, severity: 'HIGH', statusEffect: 'FLAGGED',
    messageTemplate: 'Year level {yearLevel} is outside the {maxYear}-year duration of {program}.', guidanceTemplate: 'Correct the year level or the program.' },
  { code: 'R-28', name: 'Program is currently offered', category: 'CONSISTENCY', type: 'VALID_PROGRAM', params: {}, severity: 'HIGH', statusEffect: 'FLAGGED',
    messageTemplate: 'Program {program} is not currently offered (phased out or invalid).', guidanceTemplate: 'Move the student to the correct active program, or consult the college if the student is completing a phased-out curriculum.' },
  { code: 'R-29', name: 'Section requires a program', category: 'CONSISTENCY', type: 'SECTION_REQUIRES_PROGRAM', params: {}, severity: 'MEDIUM', statusEffect: 'FLAGGED',
    messageTemplate: 'Section {section} is assigned but the record has no program.', guidanceTemplate: 'Assign the program first, or clear the section.' },
  { code: 'R-30', name: 'Campus offers the program', category: 'CONSISTENCY', type: 'CAMPUS_OFFERS_PROGRAM', params: {}, severity: 'HIGH', statusEffect: 'FLAGGED',
    messageTemplate: '{program} is not offered at the {campus} campus.', guidanceTemplate: 'Correct the campus or the program. Program offerings per campus are listed in Settings.' },
];

export const STAFF = [
  { email: 'admin@chmsu.edu.ph', password: 'Admin@2026', firstName: 'Carmelo', lastName: 'Javellana', role: 'ADMIN' },
  { email: 'registrar@chmsu.edu.ph', password: 'Registrar@2026', firstName: 'Liza', lastName: 'Gonzales', role: 'REGISTRAR' },
  { email: 'registrar2@chmsu.edu.ph', password: 'Registrar@2026', firstName: 'Ramon', lastName: 'Tupas', role: 'REGISTRAR' },
  { email: 'faculty1@chmsu.edu.ph', password: 'Faculty@2026', firstName: 'Ana', lastName: 'Villareal', role: 'FACULTY', assignments: [{ program: 'BSIS' }, { program: 'BSCS' }] },
  { email: 'faculty2@chmsu.edu.ph', password: 'Faculty@2026', firstName: 'Jose', lastName: 'Lacson', role: 'FACULTY', assignments: [{ program: 'BEED' }, { program: 'BSED' }] },
  { email: 'faculty3@chmsu.edu.ph', password: 'Faculty@2026', firstName: 'Grace', lastName: 'Yulo', role: 'FACULTY', assignments: [{ program: 'BSCRIM' }, { program: 'BSF', section: '2A' }] },
];

export const STUDENT_PASSWORD = 'Student@2026';

export const FIRST_MALE = ['Juan', 'Carlo', 'Miguel', 'Rafael', 'Christian', 'Kenneth', 'Daniel', 'Paolo', 'Gabriel', 'Angelo', 'Jerome', 'Vincent', 'Adrian', 'Patrick', 'Rodel', 'Jericho', 'Francis', 'Lorenzo', 'Enrico', 'Bryan'];
export const FIRST_FEMALE = ['Angelica', 'Kristel', 'Patricia', 'Camille', 'Joanna', 'Nicole', 'Bea', 'Hazel', 'Princess', 'Shiela', 'Rose Ann', 'Janelle', 'Katrina', 'Erica', 'Clarisse', 'Jasmine', 'Trisha', 'Danica', 'Lovely', 'Cherry'];
export const LAST_NAMES = ['Lacson', 'Villanueva', 'Sarmiento', 'Javier', 'Montilla', 'Araneta', 'Jalandoni', 'Salvador', 'Cuenca', 'Alvarez', 'Belmonte', 'Divinagracia', 'Escalante', 'Ferrer', 'Golez', 'Infante', 'Jardeleza', 'Magbanua', 'Nava', 'Ocampo', 'Pama', 'Querubin', 'Ramos', 'Sanson', 'Torres', 'Uy', 'Valderrama', 'Yap', 'Zamora', 'Abello', 'Bautista', 'Deocampo', 'Espinosa', 'Fernandez', 'Guanzon', 'Hinolan', 'Labrador', 'Mirasol', 'Treñas', 'Palmares'];
export const PLACES = {
  TAL: [['Talisay City', ['Zone 12', 'Concepcion', 'Matab-ang', 'Efigenio Lizares', 'Dos Hermanas']], ['Silay City', ['Rizal', 'Guinhalaran', 'Mambulac']]],
  ALJ: [['Bacolod City', ['Mandalagan', 'Villamonte', 'Taculing', 'Alijis', 'Estefania']], ['Bago City', ['Poblacion', 'Balingasag']], ['Murcia', ['Minoyan', 'Blumentritt']]],
  FT: [['Bacolod City', ['Bata', 'Granada', 'Mansilingan', 'Tangub']], ['Talisay City', ['Zone 14', 'Bubog']]],
  BIN: [['Binalbagan', ['Poblacion', 'Santol', 'Canmoros']], ['Himamaylan City', ['Su-ay', 'Aguisan']], ['Kabankalan City', ['Hilamonan', 'Tampalon']]],
};
export const PREVIOUS_SCHOOLS = ['University of St. La Salle', 'University of Negros Occidental-Recoletos', 'STI West Negros University', 'Colegio San Agustin-Bacolod', 'Negros Oriental State University'];
