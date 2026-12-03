import { Router } from 'express';
import { prisma } from '../db.js';
import {
  ENROLLMENT_TYPES,
  ENROLLMENT_TYPE_LABELS,
  ENROLLMENT_STATUSES,
  ENROLLMENT_STATUS_LABELS,
  RECORD_STATUSES,
  RECORD_STATUS_LABELS,
  REQUIREMENT_STATUS_LABELS,
  RULE_CATEGORY_LABELS,
  SEX_VALUES,
  CIVIL_STATUS_VALUES,
  SEMESTERS,
  ROLE_LABELS,
} from '../lib/constants.js';
import { getSettings } from '../services/settings.js';

const router = Router();

router.get('/', async (req, res) => {
  const [campuses, programs, settings, rules] = await Promise.all([
    prisma.campus.findMany({ orderBy: { name: 'asc' } }),
    prisma.program.findMany({ orderBy: { code: 'asc' }, include: { offerings: { select: { campusId: true } } } }),
    getSettings(),
    req.user.role === 'ADMIN' || req.user.role === 'REGISTRAR'
      ? prisma.validationRule.findMany({ orderBy: { code: 'asc' }, select: { code: true, name: true } })
      : [],
  ]);
  res.json({
    campuses,
    programs: programs.map(({ offerings, ...p }) => ({ ...p, campusIds: offerings.map((o) => o.campusId) })),
    rules,
    enrollmentTypes: ENROLLMENT_TYPES.map((v) => ({ value: v, label: ENROLLMENT_TYPE_LABELS[v] })),
    enrollmentStatuses: ENROLLMENT_STATUSES.map((v) => ({ value: v, label: ENROLLMENT_STATUS_LABELS[v] })),
    recordStatuses: RECORD_STATUSES.map((v) => ({ value: v, label: RECORD_STATUS_LABELS[v] })),
    requirementStatuses: REQUIREMENT_STATUS_LABELS,
    ruleCategories: RULE_CATEGORY_LABELS,
    roles: ROLE_LABELS,
    sexValues: SEX_VALUES,
    civilStatusValues: CIVIL_STATUS_VALUES,
    semesters: SEMESTERS,
    settings: {
      institutionName: settings.institutionName,
      institutionShortName: settings.institutionShortName,
      registrarOffice: settings.registrarOffice,
      activeAcademicYear: settings.activeAcademicYear,
      activeSemester: settings.activeSemester,
    },
  });
});

export default router;
