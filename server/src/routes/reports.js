import { Router } from 'express';
import { prisma } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { audit, clientIp } from '../lib/audit.js';
import { ROLE_LABELS } from '../lib/constants.js';
import { renderReportPdf } from '../lib/pdf.js';
import { reportToCsv } from '../lib/csv.js';
import { buildReport } from '../services/reports.js';
import { dashboardData } from '../services/dashboard.js';
import { getSettings } from '../services/settings.js';

export const dashboardRouter = Router();
dashboardRouter.use(requireRole('ADMIN', 'REGISTRAR'));
dashboardRouter.get('/', async (req, res) => {
  res.json(await dashboardData());
});

const router = Router();
router.use(requireRole('ADMIN', 'REGISTRAR'));

router.get('/:type', async (req, res, next) => {
  const format = String(req.query.format || 'json');
  if (!['json', 'csv', 'pdf'].includes(format)) {
    return res.status(400).json({ error: 'Format must be json, csv or pdf.' });
  }
  const report = await buildReport(req.params.type, req.query);
  if (format === 'json') return res.json(report);

  const settings = await getSettings();
  let campusLine = settings.institutionAddress;
  if (Number.isInteger(Number(req.query.campusId)) && Number(req.query.campusId) > 0) {
    const c = await prisma.campus.findUnique({ where: { id: Number(req.query.campusId) } });
    if (c) campusLine = `${c.name} Campus${c.location ? `, ${c.location}` : ''}`;
  }
  const meta = {
    institutionName: settings.institutionName,
    office: settings.registrarOffice,
    campusLine,
    generatedBy: `${req.user.firstName} ${req.user.lastName} (${ROLE_LABELS[req.user.role]})`,
    generatedAt: new Date(),
  };
  const stamp = new Date().toISOString().slice(0, 10);
  await audit({
    userId: req.user.id,
    action: 'REPORT_EXPORT',
    entityType: 'Report',
    summary: `Exported ${report.title} as ${format.toUpperCase()} (${report.filtersText})`,
    ip: clientIp(req),
  });
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="chmsu-${report.fileBase}-${stamp}.csv"`);
    return res.send(reportToCsv(report, meta));
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="chmsu-${report.fileBase}-${stamp}.pdf"`);
  const doc = renderReportPdf(report, meta);
  doc.on('error', (err) => {
    if (!res.headersSent) next(err);
    else res.destroy();
  });
  doc.pipe(res);
  return undefined;
});

export default router;
