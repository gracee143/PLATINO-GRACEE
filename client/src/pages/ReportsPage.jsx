import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bar } from 'react-chartjs-2';
import { api, download, qs } from '../api.js';
import { useFetch, useAction } from '../hooks.js';
import { useLookups } from '../components/LookupsContext.jsx';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';
import { PageHeader, StatCard, Loading, ErrorAlert, Spinner } from '../components/ui.jsx';
import { baseOptions, GREEN } from '../lib/charts.js';
import { fmtDateTime } from '../lib/format.js';

const REPORTS = [
  { key: 'flagged', label: 'Flagged Records', icon: 'flag', filters: ['ruleCode', 'programId', 'campusId', 'from', 'to'] },
  { key: 'incomplete', label: 'Incomplete Requirements', icon: 'list-check', filters: ['programId', 'yearLevel', 'campusId'] },
  { key: 'duplicates', label: 'Duplicate Candidates', icon: 'intersect', filters: [] },
  { key: 'validation-summary', label: 'Validation Summary', icon: 'shield-check', filters: ['from', 'to'] },
  { key: 'enrollment-summary', label: 'Enrollment Summary', icon: 'bar-chart', filters: ['programId', 'campusId', 'yearLevel', 'academicYear', 'semester'] },
];
const EMPTY = { ruleCode: '', programId: '', campusId: '', yearLevel: '', from: '', to: '', academicYear: '', semester: '' };

export default function ReportsPage() {
  const { lookups } = useLookups();
  const { user, settings } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const type = REPORTS.find((r) => r.key === params.get('report')) || REPORTS[0];
  const [filters, setFilters] = useState(EMPTY);
  const active = Object.fromEntries(type.filters.map((k) => [k, filters[k]]));
  const hasActiveFilters = Object.values(active).some(Boolean);
  const query = qs(active);
  const { data, loading, error, reload } = useFetch(`/reports/${type.key}${query}`);
  const generatedAt = useMemo(() => (data ? new Date() : null), [data]);
  const [busy, run] = useAction(toast);
  const overview = useFetch('/dashboard');
  const t = overview.data?.totals;
  const pct = (n) => (t?.students ? `${Math.round((n / t.students) * 100)}% of ${t.students} records` : '');
  const share = (n) => (t?.students ? (n / t.students) * 100 : 0);
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  const has = (k) => type.filters.includes(k);
  const exportAs = (format) => run(() => download(`/reports/${type.key}${qs({ ...active, format })}`)).catch(() => {});
  const remind = () =>
    run(() => api.post('/notifications/reminders/pending-requirements', active), (r) => `Reminders sent to ${r.sent} student(s). ${r.withoutAccount} student(s) have no portal account.`).catch(() => {});

  return (
    <>
      <PageHeader title="Reports" icon="file-earmark-bar-graph" subtitle="Decision-support reports. View on screen, then export to PDF or CSV with the official header." />
      {t && (
        <div className="row g-3 mb-4 no-print">
          <div className="col-6 col-xl-3">
            <StatCard label="Complete" value={t.COMPLETE} icon="check-circle" variant="success" hint={pct(t.COMPLETE)} share={share(t.COMPLETE)} />
          </div>
          <div className="col-6 col-xl-3">
            <StatCard label="Incomplete" value={t.INCOMPLETE} icon="clipboard-minus" variant="warning" hint={pct(t.INCOMPLETE)} share={share(t.INCOMPLETE)} onClick={() => setParams({ report: 'incomplete' })} />
          </div>
          <div className="col-6 col-xl-3">
            <StatCard label="For Verification" value={t.FOR_VERIFICATION} icon="files" variant="info" hint={`${t.pendingVerification} document(s) waiting`} share={share(t.FOR_VERIFICATION)} />
          </div>
          <div className="col-6 col-xl-3">
            <StatCard label="Flagged" value={t.FLAGGED} icon="flag" variant="danger" hint={`${t.openFlags} open issue(s)`} share={share(t.FLAGGED)} onClick={() => setParams({ report: 'flagged' })} />
          </div>
        </div>
      )}
      <ul className="nav nav-tabs mb-3 flex-nowrap overflow-auto">
        {REPORTS.map((r) => (
          <li className="nav-item" key={r.key}>
            <button type="button" className={`nav-link text-nowrap ${type.key === r.key ? 'active' : ''}`} onClick={() => setParams({ report: r.key })}>
              <i className={`bi bi-${r.icon} me-1`} />
              {r.label}
            </button>
          </li>
        ))}
      </ul>

      <div className="card mb-3 no-print">
        <div className="card-body filter-bar">
          <div className="row g-2 align-items-end">
            {has('ruleCode') && (
              <div className="col-md-3">
                <label className="form-label small">Rule</label>
                <select className="form-select" value={filters.ruleCode} onChange={set('ruleCode')}>
                  <option value="">All rules</option>
                  {lookups?.rules.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.code} {r.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {has('programId') && (
              <div className="col-md-2">
                <label className="form-label small">Program</label>
                <select className="form-select" value={filters.programId} onChange={set('programId')}>
                  <option value="">All programs</option>
                  {lookups?.programs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {has('campusId') && (
              <div className="col-md-2">
                <label className="form-label small">Campus</label>
                <select className="form-select" value={filters.campusId} onChange={set('campusId')}>
                  <option value="">All campuses</option>
                  {lookups?.campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {has('yearLevel') && (
              <div className="col-md-2">
                <label className="form-label small">Year level</label>
                <select className="form-select" value={filters.yearLevel} onChange={set('yearLevel')}>
                  <option value="">All</option>
                  {[1, 2, 3, 4, 5].map((y) => (
                    <option key={y} value={y}>
                      Year {y}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {has('academicYear') && (
              <div className="col-md-2">
                <label className="form-label small">Academic year</label>
                <input className="form-control" placeholder="2026-2027" value={filters.academicYear} onChange={set('academicYear')} />
              </div>
            )}
            {has('semester') && (
              <div className="col-md-2">
                <label className="form-label small">Semester</label>
                <select className="form-select" value={filters.semester} onChange={set('semester')}>
                  <option value="">All</option>
                  {lookups?.semesters.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </div>
            )}
            {has('from') && (
              <div className="col-md-2">
                <label className="form-label small">From</label>
                <input type="date" className="form-control" value={filters.from} onChange={set('from')} />
              </div>
            )}
            {has('to') && (
              <div className="col-md-2">
                <label className="form-label small">To</label>
                <input type="date" className="form-control" value={filters.to} onChange={set('to')} />
              </div>
            )}
            <div className="col-12 d-flex flex-wrap gap-2 align-items-center justify-content-end">
              {hasActiveFilters && (
                <button type="button" className="btn btn-link btn-sm me-auto px-0" onClick={() => setFilters(EMPTY)}>
                  Clear filters
                </button>
              )}
              {type.key === 'incomplete' && (
                <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={remind}>
                  <i className="bi bi-bell me-1" />
                  Send reminders
                </button>
              )}
              {type.key === 'duplicates' && (
                <Link to="/duplicates" className="btn btn-outline-primary">
                  <i className="bi bi-intersect me-1" />
                  Compare and merge
                </Link>
              )}
              <button type="button" className="btn btn-outline-secondary" onClick={() => window.print()}>
                <i className="bi bi-printer me-1" />
                Print
              </button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => exportAs('pdf')}>
                {busy ? <Spinner /> : <i className="bi bi-file-earmark-pdf me-1" />}
                Export PDF
              </button>
              <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={() => exportAs('csv')}>
                <i className="bi bi-filetype-csv me-1" />
                Export CSV
              </button>
            </div>
          </div>
        </div>
      </div>

      <ErrorAlert error={error} onRetry={reload} />
      {loading && !data && <Loading />}
      {data && (
        <div className="card">
          <div className="card-body">
            <div className="text-center border-bottom pb-3 mb-3">
              <img src="/chmsu-logo.png" alt={`${settings?.institutionShortName || 'CHMSU'} seal`} className="report-logo mb-2" />
              <div className="fw-bold fs-5 text-chmsu">{settings?.institutionName}</div>
              <div className="fw-semibold">{settings?.registrarOffice}</div>
              <div className="fs-5 fw-bold mt-2">{data.title}</div>
              <div className="small text-muted">
                Filters: {data.filtersText} · Generated {fmtDateTime(generatedAt)} by {user.firstName} {user.lastName}
              </div>
            </div>
            {data.summary?.length > 0 && (
              <div className="summary-tiles mb-4">
                {data.summary.map((s) => (
                  <div key={s.label} className="summary-tile">
                    <div className="small text-muted">{s.label}</div>
                    <div className="big-figure mt-2">{s.value}</div>
                  </div>
                ))}
              </div>
            )}
            {data.trend && (
              <div className="chart-box mb-4">
                <Bar
                  data={{
                    labels: data.trend.map((w) => w.weekLabel.replace('Week of ', '')),
                    datasets: [
                      { label: 'Issues detected', data: data.trend.map((w) => w.detected), backgroundColor: '#dc3545', borderRadius: 3 },
                      { label: 'Issues resolved', data: data.trend.map((w) => w.resolved), backgroundColor: GREEN, borderRadius: 3 },
                    ],
                  }}
                  options={{ ...baseOptions, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }}
                />
              </div>
            )}
            {data.sections.map((sec, si) => (
              <div key={si} className="mb-4">
                {sec.heading && <h2 className="h6 text-chmsu">{sec.heading}</h2>}
                <div className="table-responsive">
                  <table className="table table-sm table-striped align-middle mb-0">
                    <thead>
                      <tr>
                        {sec.columns.map((c) => (
                          <th key={c.key}>{c.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sec.rows.length === 0 && (
                        <tr>
                          <td colSpan={sec.columns.length} className="text-center text-muted py-4">
                            No records match the selected filters.
                          </td>
                        </tr>
                      )}
                      {sec.rows.map((row, ri) => (
                        <tr key={ri}>
                          {sec.columns.map((c) => (
                            <td key={c.key} className="small">
                              {row.studentId && ['studentNumber', 'name'].includes(c.key) ? <Link to={`/students/${row.studentId}`}>{row[c.key]}</Link> : String(row[c.key] ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
