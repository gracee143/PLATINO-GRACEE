// Decision-support reports. Each builder returns
// { title, filtersText, summary, sections: [{ heading, columns, rows }] } which is rendered
// on screen (JSON), as PDF, or as CSV.

import { prisma as defaultPrisma } from '../db.js';
import {
  ENROLLMENT_STATUSES,
  ENROLLMENT_STATUS_LABELS,
  ENROLLMENT_TYPE_LABELS,
  RECORD_STATUS_LABELS,
  RULE_CATEGORY_LABELS,
  REQUIREMENT_STATUS_LABELS,
} from '../lib/constants.js';
import { formatDate, formatDateTime, weekStartIso, todayIso, shiftIso, isValidIsoDate } from '../lib/dates.js';
import { badRequest } from '../lib/errors.js';
import { parseRequirement } from '../validation/engine.js';
import { applicableRequirements } from '../validation/ruleTypes.js';
import { fullName } from '../validation/fields.js';
import { listDuplicatePairs } from './duplicates.js';

const int = (v) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
const yearLabel = (y) => (y ? `${y}${['th', 'st', 'nd', 'rd'][y % 10 > 3 || [11, 12, 13].includes(y % 100) ? 0 : y % 10]} Year` : 'Unknown');

async function filterLabels(q, db) {
  const parts = [];
  if (int(q.programId)) {
    const p = await db.program.findUnique({ where: { id: int(q.programId) } });
    if (p) parts.push(`Program: ${p.code}`);
  }
  if (int(q.campusId)) {
    const c = await db.campus.findUnique({ where: { id: int(q.campusId) } });
    if (c) parts.push(`Campus: ${c.name}`);
  }
  if (int(q.yearLevel)) parts.push(`Year level: ${q.yearLevel}`);
  if (q.ruleCode) parts.push(`Rule: ${q.ruleCode}`);
  if (q.severity) parts.push(`Severity: ${q.severity}`);
  if (q.academicYear) parts.push(`A.Y. ${q.academicYear}`);
  if (q.semester) parts.push(q.semester);
  if (q.from) parts.push(`From ${q.from}`);
  if (q.to) parts.push(`To ${q.to}`);
  return parts.join('; ') || 'None (all records)';
}

function dateRange(q) {
  const range = {};
  if (q.from) {
    const raw = String(q.from);
    if (!isValidIsoDate(raw)) throw badRequest('Invalid "from" date. Use YYYY-MM-DD.');
    range.gte = new Date(`${raw}T00:00:00+08:00`);
  }
  if (q.to) {
    const raw = String(q.to);
    if (!isValidIsoDate(raw)) throw badRequest('Invalid "to" date. Use YYYY-MM-DD.');
    range.lte = new Date(`${raw}T23:59:59.999+08:00`);
  }
  if (range.gte && range.lte && range.gte > range.lte) {
    throw badRequest('"From" date cannot be after "To" date.');
  }
  return Object.keys(range).length ? range : undefined;
}

function studentFilter(q) {
  const where = { deletedAt: null };
  if (int(q.programId)) where.programId = int(q.programId);
  if (int(q.campusId)) where.campusId = int(q.campusId);
  if (int(q.yearLevel)) where.yearLevel = int(q.yearLevel);
  return where;
}

// 1. Flagged records -------------------------------------------------------------------
async function flaggedReport(q, db) {
  const where = {
    status: 'OPEN',
    statusEffect: { not: 'ADVISORY' },
    student: studentFilter(q),
  };
  if (q.ruleCode) where.ruleCode = String(q.ruleCode);
  if (q.severity) where.severity = String(q.severity);
  if (q.category) where.category = String(q.category);
  const created = dateRange(q);
  if (created) where.createdAt = created;
  const flags = await db.validationFlag.findMany({
    where,
    include: { student: { include: { program: true, campus: true } }, rule: { select: { name: true } } },
    orderBy: [{ student: { lastName: 'asc' } }, { ruleCode: 'asc' }],
  });
  const rows = flags.map((f) => ({
    studentId: f.studentId,
    flagId: f.id,
    studentNumber: f.student.studentNumber,
    name: fullName(f.student),
    program: f.student.program?.code || 'Unknown',
    yearLevel: f.student.yearLevel ?? 'Unknown',
    campus: f.student.campus?.name || 'Unknown',
    rule: `${f.ruleCode} ${f.rule?.name || ''}`.trim(),
    ruleCode: f.ruleCode,
    category: RULE_CATEGORY_LABELS[f.category] || f.category,
    severity: f.severity,
    issue: f.message,
    guidance: f.guidance,
    flaggedOn: formatDate(f.createdAt),
  }));
  return {
    title: 'Flagged Records Report',
    summary: [
      { label: 'Open issues', value: rows.length },
      { label: 'Records affected', value: new Set(rows.map((r) => r.studentId)).size },
    ],
    sections: [
      {
        columns: [
          { key: 'studentNumber', label: 'Student No.', width: 1.3 },
          { key: 'name', label: 'Name', width: 1.6 },
          { key: 'program', label: 'Program', width: 0.8 },
          { key: 'yearLevel', label: 'Yr', width: 0.35 },
          { key: 'campus', label: 'Campus', width: 0.9 },
          { key: 'rule', label: 'Rule', width: 1.6 },
          { key: 'severity', label: 'Severity', width: 0.6 },
          { key: 'issue', label: 'Issue (plain-language explanation)', width: 3.2 },
          { key: 'flaggedOn', label: 'Flagged On', width: 0.8 },
        ],
        rows,
      },
    ],
  };
}

// 2. Incomplete requirements --------------------------------------------------------------
async function incompleteReport(q, db) {
  const [students, reqRows] = await Promise.all([
    db.student.findMany({
      where: studentFilter(q),
      include: { program: true, campus: true, requirements: true },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    }),
    db.requirement.findMany(),
  ]);
  const reqs = reqRows.map(parseRequirement);
  const reqById = new Map(reqs.map((r) => [r.id, r]));
  const groups = new Map();
  const detail = [];
  for (const s of students) {
    const applicable = applicableRequirements(reqs, s).filter((r) => r.isRequired);
    const statusByReq = new Map(s.requirements.map((i) => [i.requirementId, i]));
    const missing = [];
    for (const r of applicable) {
      const item = statusByReq.get(r.id);
      const st = item?.status || 'PENDING';
      if (st !== 'VERIFIED') missing.push({ name: reqById.get(r.id).name, status: st, reason: item?.rejectionReason });
    }
    const key = `${s.program?.code || 'Unknown'}|${s.yearLevel ?? 0}`;
    if (!groups.has(key)) groups.set(key, { program: s.program?.code || 'Unknown', programName: s.program?.name || 'No program', yearLevel: s.yearLevel, students: 0, incomplete: 0, items: 0, verified: 0, required: 0 });
    const g = groups.get(key);
    g.students++;
    g.required += applicable.length;
    g.verified += applicable.length - missing.length;
    if (missing.length) {
      g.incomplete++;
      g.items += missing.length;
      detail.push({
        studentId: s.id,
        studentNumber: s.studentNumber,
        name: fullName(s),
        program: s.program?.code || 'Unknown',
        yearLevel: s.yearLevel ?? 'Unknown',
        campus: s.campus?.name || 'Unknown',
        enrollmentType: ENROLLMENT_TYPE_LABELS[s.enrollmentType] || s.enrollmentType,
        outstanding: missing
          .map((m) => `${m.name} (${REQUIREMENT_STATUS_LABELS[m.status]}${m.status === 'REJECTED' && m.reason ? `: ${m.reason}` : ''})`)
          .join('; '),
        count: missing.length,
        hasAccount: !!s.userId,
      });
    }
  }
  const summaryRows = [...groups.values()]
    .sort((a, b) => a.program.localeCompare(b.program) || (a.yearLevel ?? 0) - (b.yearLevel ?? 0))
    .map((g) => ({
      program: g.program,
      programName: g.programName,
      yearLevel: yearLabel(g.yearLevel),
      students: g.students,
      incomplete: g.incomplete,
      items: g.items,
      completion: g.required ? `${Math.round((g.verified / g.required) * 100)}%` : 'n/a',
    }));
  return {
    title: 'Incomplete Requirements Report',
    summary: [
      { label: 'Students checked', value: students.length },
      { label: 'Students with outstanding requirements', value: detail.length },
      { label: 'Outstanding items', value: detail.reduce((a, d) => a + d.count, 0) },
    ],
    sections: [
      {
        heading: 'Summary by Program and Year Level',
        columns: [
          { key: 'program', label: 'Program', width: 0.8 },
          { key: 'programName', label: 'Program Name', width: 2.4 },
          { key: 'yearLevel', label: 'Year Level', width: 0.8 },
          { key: 'students', label: 'Students', width: 0.7 },
          { key: 'incomplete', label: 'With Outstanding Req.', width: 1 },
          { key: 'items', label: 'Outstanding Items', width: 0.9 },
          { key: 'completion', label: 'Required Docs Verified', width: 1 },
        ],
        rows: summaryRows,
      },
      {
        heading: 'Students with Outstanding Required Documents',
        columns: [
          { key: 'studentNumber', label: 'Student No.', width: 1.2 },
          { key: 'name', label: 'Name', width: 1.5 },
          { key: 'program', label: 'Program', width: 0.7 },
          { key: 'yearLevel', label: 'Yr', width: 0.35 },
          { key: 'campus', label: 'Campus', width: 0.9 },
          { key: 'enrollmentType', label: 'Type', width: 0.8 },
          { key: 'outstanding', label: 'Outstanding Requirements (status)', width: 4 },
          { key: 'count', label: 'Count', width: 0.5 },
        ],
        rows: detail,
      },
    ],
  };
}

// 3. Duplicate candidates -----------------------------------------------------------------
async function duplicatesReport(q, db) {
  const pairs = await listDuplicatePairs(db);
  const rows = pairs.map((p) => ({
    key: p.key,
    aId: p.a.id,
    bId: p.b.id,
    recordA: `${p.a.studentNumber} - ${p.a.fullName}`,
    detailsA: `Born ${p.a.birthdate || 'Unknown'}; ${p.a.program?.code || 'No program'}; ${p.a.campus?.name || 'No campus'}; ${p.a.email || 'no email'}`,
    recordB: `${p.b.studentNumber} - ${p.b.fullName}`,
    detailsB: `Born ${p.b.birthdate || 'Unknown'}; ${p.b.program?.code || 'No program'}; ${p.b.campus?.name || 'No campus'}; ${p.b.email || 'no email'}`,
    rules: p.rules.map((r) => `${r.code} ${r.name}`).join('; '),
    detected: formatDate(p.detectedAt),
  }));
  return {
    title: 'Duplicate Candidates Report',
    summary: [{ label: 'Candidate pairs awaiting review', value: rows.length }],
    sections: [
      {
        columns: [
          { key: 'recordA', label: 'Record A', width: 1.8 },
          { key: 'detailsA', label: 'Record A Details', width: 2.2 },
          { key: 'recordB', label: 'Record B', width: 1.8 },
          { key: 'detailsB', label: 'Record B Details', width: 2.2 },
          { key: 'rules', label: 'Matched By', width: 2 },
          { key: 'detected', label: 'Detected', width: 0.8 },
        ],
        rows,
      },
    ],
  };
}

// 4. Validation summary -------------------------------------------------------------------
async function validationSummaryReport(q, db) {
  const created = dateRange(q);
  const flagWhere = { student: { deletedAt: null }, ...(created ? { createdAt: created } : {}) };
  const [rules, grouped, runs] = await Promise.all([
    db.validationRule.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
    db.validationFlag.groupBy({ by: ['ruleCode', 'status'], where: flagWhere, _count: { _all: true } }),
    db.validationRun.findMany({
      orderBy: { startedAt: 'desc' },
      take: 15,
      include: { triggeredBy: { select: { firstName: true, lastName: true } } },
    }),
  ]);
  const counts = new Map();
  for (const g of grouped) {
    if (!counts.has(g.ruleCode)) counts.set(g.ruleCode, { OPEN: 0, RESOLVED: 0, DISMISSED: 0 });
    counts.get(g.ruleCode)[g.status] = g._count._all;
  }
  const ruleRows = rules.map((r) => {
    const c = counts.get(r.code) || { OPEN: 0, RESOLVED: 0, DISMISSED: 0 };
    return {
      code: r.code,
      name: r.name,
      category: RULE_CATEGORY_LABELS[r.category] || r.category,
      severity: r.severity,
      enabled: r.enabled ? 'Yes' : 'No',
      open: c.OPEN,
      resolved: c.RESOLVED,
      dismissed: c.DISMISSED,
      total: c.OPEN + c.RESOLVED + c.DISMISSED,
    };
  });

  // Weekly detection trend (last 12 weeks unless a range is given, capped at 104 weeks)
  const toIso = q.to || todayIso();
  const fromIso = q.from || shiftIso(toIso, { days: -7 * 11 });
  const start = new Date(`${weekStartIso(new Date(`${fromIso}T12:00:00+08:00`))}T00:00:00+08:00`);
  const end = new Date(`${toIso}T23:59:59.999+08:00`);
  if ((end.getTime() - start.getTime()) / (7 * 86400000) > 104) {
    throw badRequest('Date range cannot exceed 2 years (104 weeks).');
  }
  const [detectedFlags, resolvedFlags] = await Promise.all([
    db.validationFlag.findMany({ where: { createdAt: { gte: start, lte: end } }, select: { createdAt: true } }),
    db.validationFlag.findMany({ where: { status: 'RESOLVED', resolvedAt: { gte: start, lte: end } }, select: { resolvedAt: true } }),
  ]);
  const weeks = new Map();
  for (let d = new Date(start); d <= end; d = new Date(d.getTime() + 7 * 86400000)) {
    weeks.set(weekStartIso(d), { week: weekStartIso(d), detected: 0, resolved: 0 });
  }
  for (const f of detectedFlags) weeks.get(weekStartIso(f.createdAt)) && weeks.get(weekStartIso(f.createdAt)).detected++;
  for (const f of resolvedFlags) weeks.get(weekStartIso(f.resolvedAt)) && weeks.get(weekStartIso(f.resolvedAt)).resolved++;
  const trendRows = [...weeks.values()].map((w) => ({ ...w, weekLabel: `Week of ${formatDate(new Date(`${w.week}T12:00:00+08:00`))}` }));

  const runRows = runs.map((r) => {
    let s = {};
    try {
      s = JSON.parse(r.summary || '{}');
    } catch {
      /* ignore */
    }
    return {
      date: formatDateTime(r.startedAt),
      scope: r.scope,
      records: r.recordsChecked,
      created: r.flagsCreated,
      resolved: r.flagsResolved,
      flagged: s.statusCounts?.FLAGGED ?? '',
      complete: s.statusCounts?.COMPLETE ?? '',
      by: r.triggeredBy ? `${r.triggeredBy.firstName} ${r.triggeredBy.lastName}` : 'System',
    };
  });

  const totalOpen = ruleRows.reduce((a, r) => a + r.open, 0);
  return {
    title: 'Validation Summary Report',
    summary: [
      { label: 'Active rules', value: rules.filter((r) => r.enabled).length },
      { label: 'Open issues', value: totalOpen },
      { label: 'Resolved issues', value: ruleRows.reduce((a, r) => a + r.resolved, 0) },
      { label: 'Dismissed', value: ruleRows.reduce((a, r) => a + r.dismissed, 0) },
    ],
    trend: trendRows,
    sections: [
      {
        heading: 'Detections per Rule',
        columns: [
          { key: 'code', label: 'Code', width: 0.5 },
          { key: 'name', label: 'Rule', width: 2.6 },
          { key: 'category', label: 'Category', width: 0.9 },
          { key: 'severity', label: 'Severity', width: 0.7 },
          { key: 'enabled', label: 'Enabled', width: 0.6 },
          { key: 'open', label: 'Open', width: 0.5 },
          { key: 'resolved', label: 'Resolved', width: 0.6 },
          { key: 'dismissed', label: 'Dismissed', width: 0.7 },
          { key: 'total', label: 'Total Detected', width: 0.8 },
        ],
        rows: ruleRows,
      },
      {
        heading: 'Detection Trend (per week)',
        columns: [
          { key: 'weekLabel', label: 'Week', width: 2 },
          { key: 'detected', label: 'Issues Detected', width: 1 },
          { key: 'resolved', label: 'Issues Resolved', width: 1 },
        ],
        rows: trendRows,
      },
      {
        heading: 'Recent Batch Validation Runs',
        columns: [
          { key: 'date', label: 'Date', width: 1.4 },
          { key: 'scope', label: 'Scope', width: 0.8 },
          { key: 'records', label: 'Records Checked', width: 0.9 },
          { key: 'created', label: 'New Flags', width: 0.7 },
          { key: 'resolved', label: 'Resolved', width: 0.7 },
          { key: 'flagged', label: 'Flagged Records', width: 0.8 },
          { key: 'complete', label: 'Complete Records', width: 0.8 },
          { key: 'by', label: 'Triggered By', width: 1.3 },
        ],
        rows: runRows,
      },
    ],
  };
}

// 5. Enrollment summary -------------------------------------------------------------------
async function enrollmentSummaryReport(q, db) {
  const where = studentFilter(q);
  if (q.academicYear) where.academicYear = String(q.academicYear);
  if (q.semester) where.semester = String(q.semester);
  const [grouped, programs, campuses, statusGroups] = await Promise.all([
    db.student.groupBy({
      by: ['programId', 'campusId', 'yearLevel', 'semester', 'enrollmentStatus'],
      where,
      _count: { _all: true },
    }),
    db.program.findMany(),
    db.campus.findMany(),
    db.student.groupBy({ by: ['campusId', 'recordStatus'], where, _count: { _all: true } }),
  ]);
  const programById = new Map(programs.map((p) => [p.id, p]));
  const campusById = new Map(campuses.map((c) => [c.id, c]));
  const rowsMap = new Map();
  for (const g of grouped) {
    const key = `${g.programId}|${g.campusId}|${g.yearLevel}|${g.semester}`;
    if (!rowsMap.has(key)) {
      rowsMap.set(key, {
        program: programById.get(g.programId)?.code || 'Unknown',
        campus: campusById.get(g.campusId)?.name || 'Unknown',
        yearLevel: g.yearLevel ?? 0,
        semester: g.semester || 'Unknown',
        ...Object.fromEntries(ENROLLMENT_STATUSES.map((s) => [s, 0])),
        total: 0,
      });
    }
    const r = rowsMap.get(key);
    r[g.enrollmentStatus] = (r[g.enrollmentStatus] || 0) + g._count._all;
    r.total += g._count._all;
  }
  const rows = [...rowsMap.values()]
    .sort((a, b) => a.program.localeCompare(b.program) || a.campus.localeCompare(b.campus) || a.yearLevel - b.yearLevel || a.semester.localeCompare(b.semester))
    .map((r) => ({ ...r, yearLevel: yearLabel(r.yearLevel) }));

  const campusRows = new Map();
  for (const g of statusGroups) {
    const name = campusById.get(g.campusId)?.name || 'Unknown';
    if (!campusRows.has(name)) campusRows.set(name, { campus: name, COMPLETE: 0, INCOMPLETE: 0, FOR_VERIFICATION: 0, FLAGGED: 0, total: 0 });
    const r = campusRows.get(name);
    r[g.recordStatus] += g._count._all;
    r.total += g._count._all;
  }
  const total = rows.reduce((a, r) => a + r.total, 0);
  return {
    title: 'Enrollment Summary Report',
    summary: [
      { label: 'Students', value: total },
      { label: 'Enrolled', value: rows.reduce((a, r) => a + r.ENROLLED, 0) },
      { label: 'Pending enrollment', value: rows.reduce((a, r) => a + r.PENDING, 0) },
    ],
    sections: [
      {
        heading: 'Enrollment by Program, Campus, Year Level and Semester',
        columns: [
          { key: 'program', label: 'Program', width: 0.8 },
          { key: 'campus', label: 'Campus', width: 1 },
          { key: 'yearLevel', label: 'Year Level', width: 0.8 },
          { key: 'semester', label: 'Semester', width: 0.9 },
          ...ENROLLMENT_STATUSES.map((s) => ({ key: s, label: ENROLLMENT_STATUS_LABELS[s].replace(' of Absence', ''), width: 0.75 })),
          { key: 'total', label: 'Total', width: 0.5 },
        ],
        rows,
      },
      {
        heading: 'Record Status by Campus',
        columns: [
          { key: 'campus', label: 'Campus', width: 1.4 },
          ...['COMPLETE', 'INCOMPLETE', 'FOR_VERIFICATION', 'FLAGGED'].map((s) => ({ key: s, label: RECORD_STATUS_LABELS[s], width: 1 })),
          { key: 'total', label: 'Total', width: 0.7 },
        ],
        rows: [...campusRows.values()].sort((a, b) => a.campus.localeCompare(b.campus)),
      },
    ],
  };
}

export const REPORTS = {
  flagged: { builder: flaggedReport, file: 'flagged-records' },
  incomplete: { builder: incompleteReport, file: 'incomplete-requirements' },
  duplicates: { builder: duplicatesReport, file: 'duplicate-candidates' },
  'validation-summary': { builder: validationSummaryReport, file: 'validation-summary' },
  'enrollment-summary': { builder: enrollmentSummaryReport, file: 'enrollment-summary' },
};

export async function buildReport(type, q, db = defaultPrisma) {
  const def = REPORTS[type];
  if (!def) throw badRequest('Unknown report type.');
  const report = await def.builder(q, db);
  report.type = type;
  report.filtersText = await filterLabels(q, db);
  report.fileBase = def.file;
  return report;
}
