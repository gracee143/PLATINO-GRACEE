import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import { api } from '../api.js';
import { useFetch, useAction } from '../hooks.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';
import { PageHeader, StatCard, Loading, ErrorAlert, EmptyState, Spinner, RecordStatusBadge, SeverityBadge, ProgressBar } from '../components/ui.jsx';
import { CATEGORY_COLORS, GREEN, baseOptions } from '../lib/charts.js';
import { fmtDateTime, yearLabel } from '../lib/format.js';

const CATEGORY_LABELS = { COMPLETENESS: 'Completeness', DUPLICATE: 'Duplicates', FORMAT: 'Format', CONSISTENCY: 'Consistency' };

export default function DashboardPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data, loading, error, reload } = useFetch('/dashboard');
  const [busy, run] = useAction(toast);
  const [job, setJob] = useState(null);

  useEffect(() => {
    api.get('/validation/jobs/active', { background: true }).then((j) => j && setJob(j)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!job || job.status !== 'RUNNING') return undefined;
    let alive = true;
    const t = setInterval(async () => {
      try {
        const next = await api.get(`/validation/jobs/${job.id}`, { background: true });
        if (!alive) return;
        setJob(next);
        if (next.status === 'COMPLETED' && next.result) {
          const r = next.result;
          toast.success(`Validated ${r.checked} records in ${(r.durationMs / 1000).toFixed(1)}s: ${r.flagsCreated} new issue(s), ${r.flagsResolved} resolved.`);
          reload(true);
        } else if (next.status === 'FAILED') {
          toast.error(next.error || 'Batch validation failed.');
        }
      } catch {
        /* ignore transient polling errors */
      }
    }, 600);
    return () => {
      alive = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id, job?.status]);

  const running = busy || job?.status === 'RUNNING';
  const runValidation = () =>
    run(() => api.post('/validation/run', { async: true }))
      .then((started) => {
        setJob(started);
        if (started.status === 'COMPLETED' && started.result) reload(true);
      })
      .catch(() => {});

  const go = (status) => navigate(`/students?recordStatus=${status}`);
  const t = data?.totals;
  const pct = (n) => (t?.students ? `${Math.round((n / t.students) * 100)}% of records` : '');
  const share = (n) => (t?.students ? (n / t.students) * 100 : 0);
  const completePct = t?.students ? Math.round((t.COMPLETE / t.students) * 100) : 0;

  return (
    <>
      <PageHeader
        title={user.role === 'ADMIN' ? 'Records overview' : 'Registrar overview'}
        crumb="Overview"
        subtitle="A clear view of records readiness and the reviews that need your attention."
        actions={
          <>
            <button type="button" className="btn btn-outline-secondary" onClick={runValidation} disabled={running}>
              {running ? <Spinner /> : <i className="bi bi-list-check me-2" />}
              {job?.status === 'RUNNING' ? `Validating (${job.percent}%)` : 'Run validation'}
            </button>
            <Link to="/students/new" className="btn btn-primary">
              <i className="bi bi-plus-lg me-2" />
              Add student
            </Link>
          </>
        }
      />
      {job?.status === 'RUNNING' && (
        <div className="card mb-3">
          <div className="card-body py-3">
            <ProgressBar value={job.checked} total={job.total || 1} label="Running batch validation in background…" />
          </div>
        </div>
      )}
      <ErrorAlert error={error} onRetry={reload} />
      {loading && !data && <Loading />}
      {data && (
        <>
          <div className="row g-3 mb-4">
            <div className="col-6 col-xl-3">
              <StatCard label="Complete" value={t.COMPLETE} icon="check-circle" variant="success" hint={pct(t.COMPLETE)} share={share(t.COMPLETE)} onClick={() => go('COMPLETE')} />
            </div>
            <div className="col-6 col-xl-3">
              <StatCard label="Incomplete" value={t.INCOMPLETE} icon="clipboard-minus" variant="warning" hint={pct(t.INCOMPLETE)} share={share(t.INCOMPLETE)} onClick={() => go('INCOMPLETE')} />
            </div>
            <div className="col-6 col-xl-3">
              <StatCard
                label="For Verification"
                value={t.FOR_VERIFICATION}
                icon="files"
                variant="info"
                hint={`${pct(t.FOR_VERIFICATION)} · ${t.pendingVerification} document(s)`}
                share={share(t.FOR_VERIFICATION)}
                onClick={() => navigate('/verification')}
              />
            </div>
            <div className="col-6 col-xl-3">
              <StatCard label="Flagged" value={t.FLAGGED} icon="flag" variant="danger" hint={pct(t.FLAGGED)} share={share(t.FLAGGED)} onClick={() => go('FLAGGED')} />
            </div>
          </div>

          <div className="row g-3 mb-4">
            <div className="col-lg-8">
              <div className="card h-100">
                <div className="card-header d-flex justify-content-between align-items-start">
                  <div>
                    Records completeness by year level
                    <div className="small text-muted fw-normal">Complete records / all records per year level</div>
                  </div>
                  <Link to="/reports?report=enrollment-summary" className="small fw-semibold">
                    View report <i className="bi bi-arrow-right" />
                  </Link>
                </div>
                <div className="card-body">
                  {data.completeByYear.map((y) => {
                    const p = y.total ? Math.round((y.complete / y.total) * 100) : 0;
                    return (
                      <div className="bar-row" key={y.yearLevel}>
                        <div>{y.yearLevel ? yearLabel(y.yearLevel) : 'Unknown year'}</div>
                        <div className="bar-track">
                          <div className="bar-fill" style={{ width: `${p}%` }} />
                        </div>
                        <div className="bar-value">
                          {y.complete}/{y.total} · {p}%
                        </div>
                      </div>
                    );
                  })}
                  <div className="small text-muted d-flex align-items-center gap-3">
                    <span className="d-inline-flex align-items-center gap-2">
                      <span className="rounded-circle d-inline-block" style={{ width: 10, height: 10, background: 'var(--chmsu)' }} />
                      Complete
                    </span>
                    <span className="d-inline-flex align-items-center gap-2">
                      <span className="rounded-circle d-inline-block" style={{ width: 10, height: 10, background: '#e9f1ec', boxShadow: 'inset 0 0 0 1px #cfdcd4' }} />
                      Needs attention
                    </span>
                  </div>
                </div>
              </div>
            </div>
            <div className="col-lg-4">
              <div className="card h-100">
                <div className="card-header">
                  Records at a glance
                  <div className="small text-muted fw-normal">{t.students} student records</div>
                </div>
                <div className="card-body">
                  <div className="d-flex align-items-baseline gap-2 mb-4 mt-2">
                    <span className="big-figure text-chmsu" style={{ fontSize: '3rem' }}>
                      {completePct}%
                    </span>
                    <span className="text-muted">complete</span>
                  </div>
                  <p>
                    {t.COMPLETE} complete records out of {t.students}. The remaining {t.students - t.COMPLETE} need documents, verification, or review.
                  </p>
                  <div className="d-flex justify-content-between border-top pt-3">
                    <span className="text-muted">Open issues</span>
                    <strong>{t.openFlags}</strong>
                  </div>
                  <div className="d-flex justify-content-between pt-2">
                    <span className="text-muted">Documents awaiting verification</span>
                    <strong>{t.pendingVerification}</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="card mb-4">
            <div className="card-header d-flex justify-content-between align-items-start">
              <div>
                Priority attention queue
                <div className="small text-muted fw-normal">Most recently flagged records. Open a record to see every issue and how to fix it.</div>
              </div>
              <Link to="/validation" className="small fw-semibold">
                View all issues <i className="bi bi-arrow-right" />
              </Link>
            </div>
            <div className="table-responsive pb-2">
              <table className="table table-hover align-middle">
                <thead>
                  <tr>
                    <th>Student / record</th>
                    <th>Issue &amp; rule</th>
                    <th>Record status</th>
                    <th>Priority</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentFlagged.length === 0 && (
                    <tr>
                      <td colSpan={5}>
                        <EmptyState icon="emoji-smile" title="No flagged records" />
                      </td>
                    </tr>
                  )}
                  {data.recentFlagged.map((s) => (
                    <tr key={s.id} className="clickable" onClick={() => navigate(`/students/${s.id}?tab=validation`)}>
                      <td className="text-nowrap">
                        <div className="fw-semibold">{s.name}</div>
                        <div className="small text-muted">
                          {s.studentNumber} · {s.program}
                          {s.yearLevel ? ` · Year ${s.yearLevel}` : ''}
                        </div>
                      </td>
                      <td>
                        <div>{s.message}</div>
                        <div className="small text-muted">
                          {s.ruleCode} · {s.ruleName}
                        </div>
                      </td>
                      <td>
                        <RecordStatusBadge status="FLAGGED" />
                      </td>
                      <td>{s.severity && <SeverityBadge severity={s.severity} />}</td>
                      <td className="fw-semibold text-chmsu text-nowrap">
                        Review <i className="bi bi-chevron-right small" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.lastRun && (
              <div className="card-footer small text-muted bg-white">
                Last batch validation: {fmtDateTime(data.lastRun.startedAt)} · {data.lastRun.recordsChecked} records checked. No record is corrected or deleted automatically.
              </div>
            )}
          </div>

          <div className="row g-3 mb-4">
            <div className="col-lg-8">
              <div className="card h-100">
                <div className="card-header">
                  Open issues by rule
                  <div className="small text-muted fw-normal">Top 10 rules with unresolved issues</div>
                </div>
                <div className="card-body">
                  {data.flagsByRule.length === 0 ? (
                    <EmptyState icon="emoji-smile" title="No open issues" />
                  ) : (
                    <div className="chart-box">
                      <Bar
                        data={{ labels: data.flagsByRule.map((r) => r.code), datasets: [{ label: 'Open issues', data: data.flagsByRule.map((r) => r.count), backgroundColor: GREEN, borderRadius: 3 }] }}
                        options={{
                          ...baseOptions,
                          plugins: { legend: { display: false }, tooltip: { callbacks: { title: (items) => `${data.flagsByRule[items[0].dataIndex].code} ${data.flagsByRule[items[0].dataIndex].name}` } } },
                          scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { grid: { display: false } } },
                        }}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="col-lg-4">
              <div className="card h-100">
                <div className="card-header">
                  Open issues by category
                  <div className="small text-muted fw-normal">Issue categories may overlap on one record</div>
                </div>
                <div className="card-body">
                  <div className="chart-box">
                    <Doughnut
                      data={{ labels: Object.values(CATEGORY_LABELS), datasets: [{ data: Object.keys(CATEGORY_LABELS).map((k) => data.flagsByCategory[k]), backgroundColor: CATEGORY_COLORS, borderWidth: 2 }] }}
                      options={{ ...baseOptions, cutout: '62%' }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="row g-3">
            <div className="col-lg-7">
              <div className="card h-100">
                <div className="card-header">
                  Issues detected vs. resolved
                  <div className="small text-muted fw-normal">Per week, last 12 weeks</div>
                </div>
                <div className="card-body d-flex flex-column">
                  <div className="chart-fill">
                    <Line
                      data={{
                        labels: data.trend.map((w) => w.label.replace(/, \d{4}$/, '')),
                        datasets: [
                          { label: 'Detected', data: data.trend.map((w) => w.detected), borderColor: '#b3352f', backgroundColor: 'rgba(179,53,47,.08)', fill: true, tension: 0.3, pointRadius: 2 },
                          { label: 'Resolved', data: data.trend.map((w) => w.resolved), borderColor: GREEN, backgroundColor: 'rgba(26,77,56,.1)', fill: true, tension: 0.3, pointRadius: 2 },
                        ],
                      }}
                      options={{
                        ...baseOptions,
                        scales: {
                          y: { beginAtZero: true, ticks: { precision: 0 } },
                          x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 16 } },
                        },
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
            <div className="col-lg-5">
              <div className="card h-100">
                <div className="card-header">
                  Required documents verified
                  <div className="small text-muted fw-normal">Share of required documents already verified</div>
                </div>
                <div className="card-body">
                  <div className="row g-4">
                    {[
                      ['By program', data.completionByProgram],
                      ['By campus', data.completionByCampus],
                    ].map(([title, rows]) => (
                      <div className="col-sm-6" key={title}>
                        <div className="small fw-semibold mb-3">{title}</div>
                        {rows.map((r) => (
                          <div key={r.label} className="mb-3">
                            <div className="d-flex justify-content-between gap-2 small mb-1">
                              <span className="text-truncate">{r.label}</span>
                              <strong>{r.rate}%</strong>
                            </div>
                            <div className="bar-track" style={{ height: 6 }}>
                              <div className="bar-fill" style={{ width: `${r.rate}%` }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}
