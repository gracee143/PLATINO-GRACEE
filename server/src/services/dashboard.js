import { prisma as defaultPrisma } from '../db.js';
import { config } from '../config.js';
import { RECORD_STATUSES, RULE_CATEGORIES } from '../lib/constants.js';
import { weekStartIso, todayIso, shiftIso, formatDate } from '../lib/dates.js';
import { parseRequirement } from '../validation/engine.js';
import { applicableRequirements } from '../validation/ruleTypes.js';
import { fullName } from '../validation/fields.js';

const CACHE_TTL_MS = 60_000;
let cache = null; // { data, expiresAt }

export function invalidateDashboardCache() {
  cache = null;
}

export async function dashboardData(db = defaultPrisma) {
  const useCache = !config.isTest && db === defaultPrisma;
  if (useCache && cache && cache.expiresAt > Date.now()) {
    return cache.data;
  }

  const active = { deletedAt: null };
  const today = todayIso();
  const start = new Date(`${weekStartIso(new Date(`${shiftIso(today, { days: -7 * 11 })}T12:00:00+08:00`))}T00:00:00+08:00`);

  const [
    total,
    byStatus,
    openFlags,
    pendingVerification,
    byCategory,
    byRule,
    rules,
    byYearStatus,
    byPlacement,
    reqRows,
    programs,
    campuses,
    recentFlagged,
    runs,
    detected,
    resolved,
  ] = await Promise.all([
    db.student.count({ where: active }),
    db.student.groupBy({ by: ['recordStatus'], where: active, _count: { _all: true } }),
    db.validationFlag.count({ where: { status: 'OPEN', statusEffect: { not: 'ADVISORY' }, student: active } }),
    db.studentRequirement.count({ where: { status: 'SUBMITTED', student: active, requirement: { active: true } } }),
    db.validationFlag.groupBy({ by: ['category'], where: { status: 'OPEN', statusEffect: { not: 'ADVISORY' }, student: active }, _count: { _all: true } }),
    db.validationFlag.groupBy({ by: ['ruleCode'], where: { status: 'OPEN', statusEffect: { not: 'ADVISORY' }, student: active }, _count: { _all: true } }),
    db.validationRule.findMany({ select: { code: true, name: true, enabled: true } }),
    db.student.groupBy({ by: ['yearLevel', 'recordStatus'], where: active, _count: { _all: true } }),
    db.student.groupBy({ by: ['programId', 'campusId', 'enrollmentType'], where: active, _count: { _all: true } }),
    db.requirement.findMany(),
    db.program.findMany({ orderBy: { code: 'asc' } }),
    db.campus.findMany({ orderBy: { name: 'asc' } }),
    db.student.findMany({
      where: { ...active, recordStatus: 'FLAGGED' },
      orderBy: { lastValidatedAt: 'desc' },
      take: 8,
      include: {
        program: true,
        campus: true,
        flags: { where: { status: 'OPEN', statusEffect: 'FLAGGED' }, include: { rule: { select: { name: true } } } },
      },
    }),
    db.validationRun.findMany({ orderBy: { startedAt: 'desc' }, take: 1 }),
    db.validationFlag.findMany({ where: { createdAt: { gte: start }, statusEffect: { not: 'ADVISORY' } }, select: { createdAt: true } }),
    db.validationFlag.findMany({ where: { status: 'RESOLVED', resolvedAt: { gte: start }, statusEffect: { not: 'ADVISORY' } }, select: { resolvedAt: true } }),
  ]);

  const statusCounts = Object.fromEntries(RECORD_STATUSES.map((s) => [s, 0]));
  for (const g of byStatus) statusCounts[g.recordStatus] = g._count._all;

  const ruleName = new Map(rules.map((r) => [r.code, r.name]));
  const flagsByRule = byRule
    .map((g) => ({ code: g.ruleCode, name: ruleName.get(g.ruleCode) || g.ruleCode, count: g._count._all }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  const flagsByCategory = Object.fromEntries(RULE_CATEGORIES.map((c) => [c, 0]));
  for (const g of byCategory) flagsByCategory[g.category] = g._count._all;

  // Required-document completion computed via database counts instead of hydrating every student (S3).
  const reqs = reqRows.map(parseRequirement);
  const activeRequired = reqs.filter((r) => r.active && r.isRequired);

  const progStats = new Map();
  const campStats = new Map();
  const ensure = (map, key) => {
    let cur = map.get(key);
    if (!cur) {
      cur = { required: 0, verified: 0, students: 0 };
      map.set(key, cur);
    }
    return cur;
  };
  for (const g of byPlacement) {
    const n = g._count._all;
    const reqCount = applicableRequirements(activeRequired, { enrollmentType: g.enrollmentType, programId: g.programId }).length;
    if (g.programId != null) {
      const p = ensure(progStats, g.programId);
      p.students += n;
      p.required += n * reqCount;
    }
    if (g.campusId != null) {
      const c = ensure(campStats, g.campusId);
      c.students += n;
      c.required += n * reqCount;
    }
  }

  const verifiedGroups = await Promise.all(
    activeRequired.map((r) =>
      db.student.groupBy({
        by: ['programId', 'campusId'],
        where: {
          ...active,
          ...(r.enrollmentTypes.length ? { enrollmentType: { in: r.enrollmentTypes } } : {}),
          ...(r.programIds.length ? { programId: { in: r.programIds } } : {}),
          requirements: { some: { requirementId: r.id, status: 'VERIFIED' } },
        },
        _count: { _all: true },
      }),
    ),
  );
  for (const groups of verifiedGroups) {
    for (const g of groups) {
      const n = g._count._all;
      if (g.programId != null) ensure(progStats, g.programId).verified += n;
      if (g.campusId != null) ensure(campStats, g.campusId).verified += n;
    }
  }

  const formatCompletion = (stats, labels) =>
    labels
      .filter((l) => stats.has(l.id))
      .map((l) => {
        const v = stats.get(l.id);
        return { label: l.label, students: v.students, rate: v.required ? Math.round((v.verified / v.required) * 1000) / 10 : 0 };
      });
  const completionByProgram = formatCompletion(progStats, programs.map((p) => ({ id: p.id, label: p.code })));
  const completionByCampus = formatCompletion(campStats, campuses.map((c) => ({ id: c.id, label: c.name })));

  // Complete records per year level (database groupBy).
  const byYear = new Map();
  for (const g of byYearStatus) {
    const y = g.yearLevel || 0;
    const cur = byYear.get(y) || { yearLevel: y, total: 0, complete: 0 };
    cur.total += g._count._all;
    if (g.recordStatus === 'COMPLETE') cur.complete += g._count._all;
    byYear.set(y, cur);
  }
  const completeByYear = [...byYear.values()].sort((a, b) => (a.yearLevel || 99) - (b.yearLevel || 99));

  // Trend: issues detected vs resolved per week, last 12 weeks.
  const weeks = [];
  for (let i = 0; i < 12; i++) {
    const wk = weekStartIso(new Date(start.getTime() + i * 7 * 86400000 + 12 * 3600000));
    weeks.push({ week: wk, label: formatDate(new Date(`${wk}T12:00:00+08:00`)), detected: 0, resolved: 0 });
  }
  const idx = new Map(weeks.map((w, i) => [w.week, i]));
  for (const f of detected) {
    const i = idx.get(weekStartIso(f.createdAt));
    if (i !== undefined) weeks[i].detected++;
  }
  for (const f of resolved) {
    const i = idx.get(weekStartIso(f.resolvedAt));
    if (i !== undefined) weeks[i].resolved++;
  }

  const result = {
    totals: {
      students: total,
      openFlags,
      pendingVerification,
      ...statusCounts,
    },
    statusCounts,
    flagsByCategory,
    flagsByRule,
    completeByYear,
    completionByProgram,
    completionByCampus,
    trend: weeks,
    recentFlagged: recentFlagged.map((s) => {
      const rank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
      const top = [...s.flags].sort((a, b) => (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9) || a.ruleCode.localeCompare(b.ruleCode))[0];
      return {
        id: s.id,
        studentNumber: s.studentNumber,
        name: fullName(s),
        program: s.program?.code || 'Unknown',
        campus: s.campus?.name || 'Unknown',
        issue: top ? `${top.ruleCode}: ${top.message}` : '',
        yearLevel: s.yearLevel,
        ruleCode: top?.ruleCode || null,
        ruleName: top?.rule?.name || null,
        message: top?.message || '',
        severity: top?.severity || null,
      };
    }),
    lastRun: runs[0] || null,
  };

  if (useCache) cache = { data: result, expiresAt: Date.now() + CACHE_TTL_MS };
  return result;
}
