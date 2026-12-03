import { prisma as defaultPrisma } from '../db.js';

/** Generates the next unused student number in the format CHMSU-YYYY-NNNNN. */
export async function nextStudentNumber(year, db = defaultPrisma) {
  const y = Number(year) || new Date().getFullYear();
  const key = `studentNumber:${y}`;
  let seq = await db.sequence.upsert({
    where: { key },
    create: { key, value: 1 },
    update: { value: { increment: 1 } },
  });
  let candidate = `CHMSU-${y}-${String(seq.value).padStart(5, '0')}`;
  while (await db.student.findFirst({ where: { studentNumber: candidate }, select: { id: true } })) {
    seq = await db.sequence.update({ where: { key }, data: { value: { increment: 1 } } });
    candidate = `CHMSU-${y}-${String(seq.value).padStart(5, '0')}`;
  }
  return candidate;
}

/** Admission year to use for new records: the start year of the active academic year. */
export async function currentAdmissionYear(db = defaultPrisma) {
  const s = await db.setting.findUnique({ where: { key: 'activeAcademicYear' } });
  const m = /^(\d{4})-\d{4}$/.exec(s?.value || '');
  return m ? Number(m[1]) : new Date().getFullYear();
}
