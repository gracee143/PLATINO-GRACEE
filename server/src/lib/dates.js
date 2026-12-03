// Date helpers. Birthdates are stored as ISO date strings (YYYY-MM-DD) to avoid timezone drift.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidIsoDate(s) {
  if (typeof s !== 'string') return false;
  const m = ISO_DATE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Today's date in Asia/Manila as YYYY-MM-DD. */
export function todayIso(now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(now);
}

/** Whole years between an ISO birthdate and an ISO reference date. Null if unknown/invalid/future. */
export function ageOn(birthdate, refIso) {
  if (!isValidIsoDate(birthdate) || !isValidIsoDate(refIso)) return null;
  if (birthdate > refIso) return null;
  const [by, bm, bd] = birthdate.split('-').map(Number);
  const [ry, rm, rd] = refIso.split('-').map(Number);
  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) age -= 1;
  return age;
}

/** Shift an ISO date by whole years and days (used by the seeder to keep ages stable over time). */
export function shiftIso(refIso, { years = 0, days = 0 } = {}) {
  const [y, m, d] = refIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y + years, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function formatDateTime(d) {
  if (!d) return '';
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(d));
}

export function formatDate(d) {
  if (!d) return '';
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  }).format(new Date(d));
}

/** Monday-based ISO week start (YYYY-MM-DD) for a Date, in Manila time. */
export function weekStartIso(date) {
  const iso = todayIso(new Date(date));
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = (dt.getUTCDay() + 6) % 7; // Monday = 0
  dt.setUTCDate(dt.getUTCDate() - dow);
  return dt.toISOString().slice(0, 10);
}
