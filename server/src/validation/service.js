// Database orchestration for the validation engine: loads data, evaluates records,
// persists flags (open / resolved / dismissed), computes record status, logs status
// changes and sends notifications.

import crypto from 'node:crypto';
import { prisma as defaultPrisma } from '../db.js';
import { parseRule, parseRequirement, buildContext, evaluateStudent, computeRecordStatus } from './engine.js';
import { notifyStudent, notifyRegistrars } from '../lib/notify.js';
import { audit } from '../lib/audit.js';
import { RECORD_STATUS_LABELS } from '../lib/constants.js';
import { STUDENT_FIELDS, fullName } from './fields.js';
import { invalidateDashboardCache } from '../services/dashboard.js';

export const STUDENT_EVAL_INCLUDE = {
  program: true,
  campus: true,
  requirements: { select: { requirementId: true, status: true, rejectionReason: true } },
};

const BASE_POPULATION_SELECT = {
  id: true,
  studentNumber: true,
  lastName: true,
  firstName: true,
  middleName: true,
  suffix: true,
  birthdate: true,
};

function populationSelectForRules(rules) {
  const select = { ...BASE_POPULATION_SELECT };
  for (const r of rules) {
    if (r.type === 'DUPLICATE_FIELD' && r.params?.field && STUDENT_FIELDS[r.params.field]) {
      select[r.params.field] = true;
    }
  }
  return select;
}

/**
 * Builds a Prisma `where` clause fetching only active records that could possibly match any
 * enabled duplicate rule for `targets` (S1). Returns null when a full population scan is needed
 * (e.g. non-ASCII diacritics or repeated spaces on a DUPLICATE_FIELD value).
 */
function buildCandidateWhere(targets, enabledRules) {
  const targetIds = targets.map((t) => t.id).filter((id) => Number.isInteger(id) && id > 0);
  const dupRules = enabledRules.filter((r) => r.category === 'DUPLICATE' || r.type.startsWith('DUPLICATE_'));
  if (!dupRules.length) return targetIds.length ? { deletedAt: null, id: { in: targetIds } } : { id: -1 };

  const or = [];
  if (targetIds.length) or.push({ id: { in: targetIds } });

  const hasNumberRule = dupRules.some((r) => r.type === 'DUPLICATE_STUDENT_NUMBER');
  if (hasNumberRule) {
    const exactNums = new Set();
    const trimmedNums = new Set();
    for (const t of targets) {
      if (!t.studentNumber) continue;
      const raw = String(t.studentNumber);
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (/[^\x00-\x7F]/.test(trimmed) || /\s{2,}/.test(trimmed)) return null;
      exactNums.add(raw);
      exactNums.add(trimmed);
      exactNums.add(trimmed.toUpperCase());
      exactNums.add(trimmed.toLowerCase());
      trimmedNums.add(trimmed);
    }
    if (exactNums.size) or.push({ studentNumber: { in: [...exactNums] } });
    for (const num of trimmedNums) or.push({ studentNumber: { contains: num, mode: 'insensitive' } });
  }

  const hasBirthdateRule = dupRules.some((r) => r.type === 'DUPLICATE_IDENTITY' || r.type === 'DUPLICATE_FUZZY_NAME');
  if (hasBirthdateRule) {
    const birthdates = [...new Set(targets.map((t) => t.birthdate).filter(Boolean))];
    if (birthdates.length) or.push({ birthdate: { in: birthdates } });
  }

  for (const r of dupRules) {
    if (r.type !== 'DUPLICATE_FIELD') continue;
    const field = r.params?.field;
    if (!field || !STUDENT_FIELDS[field]) continue;
    const values = [];
    for (const t of targets) {
      const v = t[field];
      if (v === null || v === undefined || v === '') continue;
      if (typeof v === 'string') {
        const trimmed = v.trim();
        if (!trimmed) continue;
        if (/[^\x00-\x7F]/.test(trimmed) || /\s{2,}/.test(trimmed)) return null;
        values.push(trimmed);
      } else {
        values.push(v);
      }
    }
    if (!values.length) continue;
    if (typeof values[0] === 'string') {
      const unique = [...new Set(values)];
      for (const v of unique) or.push({ [field]: { contains: v, mode: 'insensitive' } });
    } else {
      or.push({ [field]: { in: [...new Set(values)] } });
    }
  }

  return or.length ? { deletedAt: null, OR: or } : { id: -1 };
}

export function toEvalStudent(row) {
  const { requirements, ...rest } = row;
  return { ...rest, checklist: new Map((requirements || []).map((i) => [i.requirementId, i])) };
}

/**
 * Loads rules and context.
 * - `targets`: when provided (single/small record set), loads only candidate duplicate records
 *   using indexed lookups instead of the entire student table (S1).
 * - `extraPopulation`: lets CSV import dry-run include rows not yet saved.
 */
export async function loadEngineData(db = defaultPrisma, { extraPopulation = [], extraRules = [], includeDisabled = false, targets = null } = {}) {
  const [rules, requirements, offerings] = await Promise.all([
    db.validationRule.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
    db.requirement.findMany(),
    db.programOffering.findMany({ select: { programId: true, campusId: true } }),
  ]);
  const parsed = rules.map(parseRule);
  const activeRules = parsed.filter((r) => r.enabled);
  const select = populationSelectForRules([...(includeDisabled ? parsed : activeRules), ...extraRules]);

  const useTargeted = Array.isArray(targets) && targets.length > 0 && targets.length <= 25 && extraPopulation.length === 0;
  const candidateWhere = useTargeted ? buildCandidateWhere(targets, activeRules) : null;
  const targetIds = useTargeted ? targets.map((t) => t.id).filter((id) => Number.isInteger(id) && id > 0) : [];

  const [reviews, population] = await Promise.all([
    db.duplicateReview.findMany({
      where:
        useTargeted && targetIds.length
          ? { decision: 'NOT_DUPLICATE', OR: [{ studentAId: { in: targetIds } }, { studentBId: { in: targetIds } }] }
          : { decision: 'NOT_DUPLICATE' },
      select: { studentAId: true, studentBId: true },
    }),
    db.student.findMany({
      where: candidateWhere || { deletedAt: null },
      select,
    }),
  ]);

  return {
    rules: includeDisabled ? parsed : activeRules,
    allRules: parsed,
    ctx: buildContext({
      population: [...population, ...extraPopulation],
      requirements: requirements.map(parseRequirement),
      offerings,
      notDuplicatePairs: reviews.map((r) => [r.studentAId, r.studentBId]),
    }),
  };
}

/** Message shown to students. Duplicate flags never reveal another person's details. */
export function publicMessage(flag) {
  if (flag.category === 'DUPLICATE') {
    return 'Your record may be a duplicate of another record. The Registrar’s Office will review it; no action is needed unless you are contacted.';
  }
  return flag.message;
}
export function publicGuidance(flag) {
  if (flag.category === 'DUPLICATE') return 'No action needed. The Registrar’s Office will merge or clear the records.';
  let detail = flag.detail || {};
  if (typeof detail === 'string') {
    try {
      detail = JSON.parse(detail);
    } catch {
      detail = {};
    }
  }
  if (detail.requirementCode) {
    if (flag.statusEffect === 'FOR_VERIFICATION') return 'No action needed. The Registrar’s Office will verify your submitted document.';
    return 'Upload the document from the Requirements section of this portal, or submit the original at the Registrar’s Office.';
  }
  return 'Please visit or contact the Office of the University Registrar to correct this information.';
}

/**
 * Live evaluation of one record (no persistence) - used by the record detail page to show
 * the full rule-by-rule checklist including Unknown / Not applicable outcomes.
 */
export async function evaluateOne(studentId, db = defaultPrisma) {
  const row = await db.student.findUnique({ where: { id: studentId }, include: STUDENT_EVAL_INCLUDE });
  if (!row) return null;
  const [{ rules, ctx }, dismissedRows] = await Promise.all([
    loadEngineData(db, { targets: [row] }),
    db.validationFlag.findMany({ where: { studentId, status: 'DISMISSED' }, select: { fingerprint: true } }),
  ]);
  const { results, findings } = evaluateStudent(toEvalStudent(row), rules, ctx);
  const dismissed = new Set(dismissedRows.map((f) => f.fingerprint));
  const effective = findings.filter((f) => !dismissed.has(f.fingerprint));
  return { results, findings, computedStatus: computeRecordStatus(effective) };
}

function runInTx(db, fn) {
  if (typeof db.$transaction === 'function') return db.$transaction(fn, { timeout: 60000, maxWait: 20000 });
  return fn(db);
}

async function persistChunk(rows, rules, ruleById, ctx, opts, db) {
  const { actorId, reason } = opts;
  const now = new Date();
  const chunkIds = rows.map((r) => r.id);
  const existingFlags = await db.validationFlag.findMany({
    where: { studentId: { in: chunkIds }, status: { in: ['OPEN', 'DISMISSED'] } },
  });
  const flagsByStudent = new Map();
  for (const f of existingFlags) {
    let list = flagsByStudent.get(f.studentId);
    if (!list) {
      list = [];
      flagsByStudent.set(f.studentId, list);
    }
    list.push(f);
  }

  const flagsToCreate = [];
  const flagsToUpdate = [];
  const resolvedDisabledIds = [];
  const resolvedPassedIds = [];
  const dismissedToCloseIds = [];
  const statusUpdates = [];
  const unchangedIds = [];
  const historyToCreate = [];
  const outcomes = [];

  for (const row of rows) {
    const { findings } = evaluateStudent(toEvalStudent(row), rules, ctx);
    const existing = flagsByStudent.get(row.id) || [];
    const openByFp = new Map();
    const dismissedByFp = new Map();
    for (const f of existing) (f.status === 'OPEN' ? openByFp : dismissedByFp).set(f.fingerprint, f);

    const currentFp = new Set();
    const related = new Set();
    let created = 0;
    let resolved = 0;

    for (const f of findings) {
      currentFp.add(f.fingerprint);
      if (f.detail?.otherStudentId) related.add(f.detail.otherStudentId);
      if (dismissedByFp.has(f.fingerprint)) continue;
      const open = openByFp.get(f.fingerprint);
      if (open) {
        if (
          open.message !== f.message ||
          open.guidance !== f.guidance ||
          open.severity !== f.severity ||
          open.statusEffect !== f.statusEffect ||
          open.category !== f.category
        ) {
          flagsToUpdate.push({
            id: open.id,
            data: {
              message: f.message,
              guidance: f.guidance,
              severity: f.severity,
              statusEffect: f.statusEffect,
              category: f.category,
              detail: JSON.stringify(f.detail || {}),
              lastSeenAt: now,
            },
          });
        }
      } else {
        flagsToCreate.push({
          studentId: row.id,
          ruleId: f.ruleId,
          ruleCode: f.ruleCode,
          fingerprint: f.fingerprint,
          category: f.category,
          severity: f.severity,
          statusEffect: f.statusEffect,
          message: f.message,
          guidance: f.guidance,
          detail: JSON.stringify(f.detail || {}),
          status: 'OPEN',
        });
        created++;
      }
    }

    for (const [fp, open] of openByFp) {
      if (currentFp.has(fp)) continue;
      const rule = ruleById.get(open.ruleId);
      if (!rule || !rule.enabled) resolvedDisabledIds.push(open.id);
      else resolvedPassedIds.push(open.id);
      if (open.category === 'DUPLICATE' || open.detail?.includes('otherStudentId')) {
        try {
          const other = JSON.parse(open.detail || '{}').otherStudentId;
          if (other) related.add(other);
        } catch {
          /* ignore */
        }
      }
      resolved++;
    }

    // A dismissal covers one occurrence: once the problem is no longer detected, close it so a recurrence reopens.
    for (const [fp, d] of dismissedByFp) {
      if (!currentFp.has(fp)) dismissedToCloseIds.push(d.id);
    }

    const effective = findings.filter((f) => !dismissedByFp.has(f.fingerprint));
    const newStatus = computeRecordStatus(effective);
    const oldStatus = row.recordStatus;
    const firstValidation = !row.lastValidatedAt;
    const changed = newStatus !== oldStatus;

    if (changed) statusUpdates.push({ id: row.id, recordStatus: newStatus });
    else unchangedIds.push(row.id);

    if (changed || firstValidation) {
      historyToCreate.push({
        studentId: row.id,
        kind: 'RECORD',
        fromStatus: firstValidation ? null : oldStatus,
        toStatus: newStatus,
        reason: reason || 'Validation run',
        changedById: actorId,
      });
    }

    outcomes.push({ row, created, resolved, oldStatus, newStatus, changed, effective, related });
  }

  await runInTx(db, async (tx) => {
    if (flagsToCreate.length) await tx.validationFlag.createMany({ data: flagsToCreate });
    for (const u of flagsToUpdate) await tx.validationFlag.update({ where: { id: u.id }, data: u.data });
    if (resolvedDisabledIds.length) {
      await tx.validationFlag.updateMany({
        where: { id: { in: resolvedDisabledIds } },
        data: { status: 'RESOLVED', resolvedAt: now, resolvedById: actorId, resolutionNote: 'Auto-resolved: the rule was disabled.' },
      });
    }
    if (resolvedPassedIds.length) {
      await tx.validationFlag.updateMany({
        where: { id: { in: resolvedPassedIds } },
        data: { status: 'RESOLVED', resolvedAt: now, resolvedById: actorId, resolutionNote: 'Auto-resolved: the record now passes this rule.' },
      });
    }
    if (dismissedToCloseIds.length) {
      await tx.validationFlag.updateMany({ where: { id: { in: dismissedToCloseIds } }, data: { status: 'RESOLVED' } });
    }
    for (const u of statusUpdates) {
      await tx.student.update({ where: { id: u.id }, data: { recordStatus: u.recordStatus, lastValidatedAt: now } });
    }
    if (unchangedIds.length) {
      await tx.student.updateMany({ where: { id: { in: unchangedIds } }, data: { lastValidatedAt: now } });
    }
    if (historyToCreate.length) await tx.statusHistory.createMany({ data: historyToCreate });
  });

  return outcomes;
}

function studentStatusMessage(newStatus, effective) {
  const label = RECORD_STATUS_LABELS[newStatus];
  if (newStatus === 'COMPLETE') return 'All required information and documents in your student record are complete and verified. No action is needed.';
  if (newStatus === 'FOR_VERIFICATION') return 'Your submitted documents are complete and are now waiting for verification by the Registrar’s Office.';
  const issues = effective
    .filter((f) => f.statusEffect !== 'ADVISORY')
    .slice(0, 5)
    .map((f) => `- Rule ${f.ruleCode}: ${publicMessage(f)}`)
    .join('\n');
  return `Your student record is now marked "${label}". Please review the items below in your portal:\n${issues}`;
}

/**
 * Validates the given students (or 'ALL') and persists the results.
 * opts: { actorId, scope, reason, notify, email, recordRun, cascade, onProgress }
 */
export async function validateStudents(studentIds, opts = {}, db = defaultPrisma) {
  const { actorId = null, scope = 'SINGLE', reason = null, notify = true, email = true, recordRun = false, cascade = true, onProgress = null } = opts;
  const startedAt = new Date();
  const run = recordRun
    ? await db.validationRun.create({ data: { scope, triggeredById: actorId, startedAt } })
    : null;

  let ids = studentIds;
  let preloadedRows = null;
  if (ids === 'ALL') {
    ids = (await db.student.findMany({ where: { deletedAt: null }, select: { id: true } })).map((s) => s.id);
  } else {
    ids = [...new Set(ids)];
    if (ids.length > 0 && ids.length <= 25) {
      preloadedRows = await db.student.findMany({ where: { id: { in: ids }, deletedAt: null }, include: STUDENT_EVAL_INCLUDE });
    }
  }

  const { rules, allRules, ctx } = await loadEngineData(db, preloadedRows ? { targets: preloadedRows } : {});
  const ruleById = new Map(allRules.map((r) => [r.id, r]));

  const summary = {
    checked: 0,
    flagsCreated: 0,
    flagsResolved: 0,
    statusChanges: 0,
    statusCounts: { COMPLETE: 0, INCOMPLETE: 0, FOR_VERIFICATION: 0, FLAGGED: 0 },
    newlyFlagged: [],
    results: [],
  };
  const processed = new Set();
  const related = new Set();

  const totalToCheck = preloadedRows ? preloadedRows.length : ids.length;
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const rows = preloadedRows
      ? preloadedRows
      : await db.student.findMany({ where: { id: { in: chunk }, deletedAt: null }, include: STUDENT_EVAL_INCLUDE });
    if (!rows.length) continue;

    const outcomes = await persistChunk(rows, rules, ruleById, ctx, { actorId, reason }, db);
    for (const r of outcomes) {
      const { row } = r;
      processed.add(row.id);
      r.related.forEach((x) => related.add(x));
      summary.checked++;
      summary.flagsCreated += r.created;
      summary.flagsResolved += r.resolved;
      summary.statusCounts[r.newStatus]++;
      summary.results.push({ studentId: row.id, status: r.newStatus, openIssues: r.effective.filter((f) => f.statusEffect !== 'ADVISORY').length });
      if (r.changed) {
        summary.statusChanges++;
        if (r.newStatus === 'FLAGGED') {
          summary.newlyFlagged.push({ id: row.id, studentNumber: row.studentNumber, name: fullName(row) });
        }
        if (notify) {
          await notifyStudent(
            row.id,
            {
              type: r.newStatus === 'COMPLETE' ? 'SUCCESS' : r.newStatus === 'FLAGGED' ? 'DANGER' : 'WARNING',
              title: `Your record status is now: ${RECORD_STATUS_LABELS[r.newStatus]}`,
              message: studentStatusMessage(r.newStatus, r.effective),
              link: '/portal',
            },
            { email },
            db,
          );
        }
      }
    }
    if (typeof onProgress === 'function') {
      onProgress({
        checked: summary.checked,
        total: totalToCheck,
        flagsCreated: summary.flagsCreated,
        flagsResolved: summary.flagsResolved,
        statusChanges: summary.statusChanges,
      });
    }
    if (preloadedRows) break;
  }

  if (notify && summary.newlyFlagged.length) {
    const n = summary.newlyFlagged.length;
    const first = summary.newlyFlagged[0];
    await notifyRegistrars(
      n === 1
        ? {
            type: 'DANGER',
            title: `Record flagged: ${first.studentNumber}`,
            message: `${first.name} (${first.studentNumber}) was flagged by validation and needs review.`,
            link: `/students/${first.id}`,
          }
        : {
            type: 'DANGER',
            title: `${n} records newly flagged`,
            message: `Validation flagged ${n} records: ${summary.newlyFlagged
              .slice(0, 5)
              .map((x) => x.studentNumber)
              .join(', ')}${n > 5 ? ', …' : ''}.`,
            link: '/students?recordStatus=FLAGGED',
          },
      {},
      db,
    );
  }

  // Duplicate counterparts must be re-checked so both sides of a pair stay consistent.
  if (cascade) {
    const extra = [...related].filter((id) => !processed.has(id));
    if (extra.length) {
      await validateStudents(extra, { ...opts, cascade: false, recordRun: false, onProgress: null, reason: reason || 'Related duplicate record changed' }, db);
    }
  }

  if (run) {
    await db.validationRun.update({
      where: { id: run.id },
      data: {
        finishedAt: new Date(),
        recordsChecked: summary.checked,
        flagsCreated: summary.flagsCreated,
        flagsResolved: summary.flagsResolved,
        summary: JSON.stringify({ statusCounts: summary.statusCounts, statusChanges: summary.statusChanges, newlyFlagged: summary.newlyFlagged.length }),
      },
    });
    summary.runId = run.id;
    await audit(
      {
        userId: actorId,
        action: 'VALIDATION_RUN',
        entityType: 'ValidationRun',
        entityId: run.id,
        summary: `Batch validation (${scope}) checked ${summary.checked} records: ${summary.flagsCreated} new flags, ${summary.flagsResolved} resolved.`,
      },
      db,
    );
  }
  invalidateDashboardCache();
  summary.durationMs = Date.now() - startedAt.getTime();
  return summary;
}

// ------------------------------------------------------------------ background batch jobs (S2)

const validationJobs = new Map();
const JOB_TTL_MS = 60 * 60 * 1000;

function pruneJobs() {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [id, job] of validationJobs) {
    if (job.status !== 'RUNNING' && job.finishedAt && new Date(job.finishedAt).getTime() < cutoff) {
      validationJobs.delete(id);
    }
  }
  while (validationJobs.size > 50) {
    const oldest = validationJobs.keys().next().value;
    if (validationJobs.get(oldest)?.status === 'RUNNING') break;
    validationJobs.delete(oldest);
  }
}

function serializeJob(job) {
  if (!job) return null;
  const percent = job.total > 0 ? Math.min(100, Math.round((job.checked / job.total) * 100)) : job.status === 'COMPLETED' ? 100 : 0;
  return { ...job, percent };
}

export function getValidationJob(jobId) {
  return serializeJob(validationJobs.get(jobId) || null);
}

export function getActiveValidationJob() {
  for (const job of validationJobs.values()) {
    if (job.status === 'RUNNING') return serializeJob(job);
  }
  return null;
}

/**
 * Starts a background batch validation job so large runs never hit reverse-proxy timeouts.
 * Returns the initial job snapshot immediately.
 */
export async function startBatchValidationJob(ids, opts = {}, db = defaultPrisma) {
  pruneJobs();
  const active = getActiveValidationJob();
  if (active) return active;

  const total = ids === 'ALL' ? await db.student.count({ where: { deletedAt: null } }) : [...new Set(ids)].length;
  const id = crypto.randomUUID();
  const job = {
    id,
    status: 'RUNNING',
    scope: opts.scope || 'ALL',
    total,
    checked: 0,
    flagsCreated: 0,
    flagsResolved: 0,
    statusChanges: 0,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    result: null,
    error: null,
  };
  validationJobs.set(id, job);

  setImmediate(async () => {
    try {
      const summary = await validateStudents(
        ids,
        {
          ...opts,
          onProgress: (p) => {
            job.checked = p.checked;
            job.total = p.total;
            job.flagsCreated = p.flagsCreated;
            job.flagsResolved = p.flagsResolved;
            job.statusChanges = p.statusChanges;
          },
        },
        db,
      );
      const { results: _results, ...rest } = summary;
      job.checked = rest.checked;
      job.total = rest.checked;
      job.flagsCreated = rest.flagsCreated;
      job.flagsResolved = rest.flagsResolved;
      job.statusChanges = rest.statusChanges;
      job.result = rest;
      job.status = 'COMPLETED';
      job.finishedAt = new Date().toISOString();
    } catch (err) {
      job.status = 'FAILED';
      job.error = err?.message || 'Batch validation failed.';
      job.finishedAt = new Date().toISOString();
    }
  });

  return serializeJob(job);
}
