import { prisma as defaultPrisma } from '../db.js';

export const DEFAULT_PRIVACY_NOTICE = `DATA PRIVACY NOTICE

Carlos Hilado Memorial State University (CHMSU), through the Office of the University Registrar, collects and processes your personal information in accordance with Republic Act No. 10173, the Data Privacy Act of 2012, and its Implementing Rules and Regulations.

What we collect: your name, birthdate, sex, civil status, contact details, address, guardian information, academic placement (program, year level, section, campus), enrollment information and the admission/enrollment documents you submit.

Why we collect it: to keep accurate student records, to check whether your admission and enrollment requirements are complete and correct, to notify you about pending or rejected requirements, and to produce aggregated (non-identifying) reports for university planning.

Who can access it: only authorized personnel according to their role. Registrar staff manage records and documents; faculty see only limited academic information about students in their assigned programs; you see only your own record.

How we protect it: access is restricted by role and password, all actions on records are recorded in an audit trail, uploaded documents are stored outside public folders, and backups are protected.

Retention: operational records follow university policy and RA 10173. Research data derived from this system is de-identified.

Your rights: you may access and request correction of your personal information, object to processing, and file a complaint with the National Privacy Commission. For concerns, contact the Office of the University Registrar or the CHMSU Data Protection Officer.

By clicking "I Acknowledge", you confirm that you have read and understood this notice.`;

export const DEFAULT_SETTINGS = {
  institutionName: 'Carlos Hilado Memorial State University',
  institutionShortName: 'CHMSU',
  institutionAddress: 'Talisay City, Negros Occidental, Philippines',
  registrarOffice: 'Office of the University Registrar',
  activeAcademicYear: '2026-2027',
  activeSemester: '1st Semester',
  privacyNotice: DEFAULT_PRIVACY_NOTICE,
};

export const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS);

export async function getSettings(db = defaultPrisma) {
  const rows = await db.setting.findMany();
  const out = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (SETTING_KEYS.includes(r.key)) out[r.key] = r.value;
  return out;
}

export async function saveSettings(values, db = defaultPrisma) {
  for (const key of SETTING_KEYS) {
    if (values[key] === undefined) continue;
    const value = String(values[key]);
    await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }
  return getSettings(db);
}
