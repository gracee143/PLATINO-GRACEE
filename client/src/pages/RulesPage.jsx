import { useState } from 'react';
import { api } from '../api.js';
import { useFetch, useAction } from '../hooks.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useLookups } from '../components/LookupsContext.jsx';
import { useToast } from '../components/Toast.jsx';
import { PageHeader, SeverityBadge, EffectBadge, Loading, ErrorAlert, Modal, Field, Spinner } from '../components/ui.jsx';

const BLANK = {
  code: '',
  name: '',
  description: '',
  category: 'COMPLETENESS',
  type: 'REQUIRED_FIELD',
  params: {},
  severity: 'MEDIUM',
  statusEffect: 'INCOMPLETE',
  messageTemplate: '',
  guidanceTemplate: '',
  enrollmentTypes: [],
  enabled: true,
  sortOrder: 99,
};

function ParamInput({ prm, value, onChange, meta }) {
  const fieldOptions = (map) => Object.entries(map).map(([k, v]) => <option key={k} value={k}>{v}</option>);
  switch (prm.kind) {
    case 'fields':
      return (
        <div className="border rounded p-2" style={{ maxHeight: 170, overflowY: 'auto' }}>
          <div className="row g-0">
            {Object.entries(meta.fields).map(([k, label]) => (
              <div className="col-6" key={k}>
                <div className="form-check">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    id={`${prm.name}-${k}`}
                    checked={(value || []).includes(k)}
                    onChange={(e) => onChange(e.target.checked ? [...(value || []), k] : (value || []).filter((x) => x !== k))}
                  />
                  <label className="form-check-label small" htmlFor={`${prm.name}-${k}`}>
                    {label}
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    case 'field':
      return (
        <select className="form-select" value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose a field…</option>
          {fieldOptions(meta.fields)}
        </select>
      );
    case 'number':
      return <input type="number" step="any" className="form-control" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
    case 'boolean':
      return (
        <div className="form-check">
          <input className="form-check-input" type="checkbox" id={`p-${prm.name}`} checked={!!value} onChange={(e) => onChange(e.target.checked)} />
          <label className="form-check-label" htmlFor={`p-${prm.name}`}>
            Yes
          </label>
        </div>
      );
    case 'list':
    case 'intList':
      return (
        <input
          className="form-control"
          value={Array.isArray(value) ? value.join(', ') : value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Comma-separated values"
        />
      );
    case 'enrollmentType':
      return (
        <select className="form-select" value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose…</option>
          {meta.enrollmentTypes.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      );
    case 'condition': {
      const v = value || {};
      return (
        <div className="input-group">
          <select className="form-select" value={v.field || ''} onChange={(e) => onChange({ ...v, field: e.target.value })}>
            <option value="">Field…</option>
            {fieldOptions(meta.conditionFields)}
          </select>
          <select className="form-select" value={v.op || ''} onChange={(e) => onChange({ ...v, op: e.target.value })}>
            <option value="">is…</option>
            {fieldOptions(meta.conditionOps)}
          </select>
          <input className="form-control" placeholder="Value" value={v.value ?? ''} onChange={(e) => onChange({ ...v, value: e.target.value })} />
        </div>
      );
    }
    default:
      return <input className={`form-control ${prm.kind === 'regex' ? 'font-monospace' : ''}`} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
  }
}

export default function RulesPage() {
  const { user } = useAuth();
  const { reload: reloadLookups } = useLookups();
  const toast = useToast();
  const isAdmin = user.role === 'ADMIN';
  const rules = useFetch('/rules');
  const meta = useFetch('/rules/meta');
  const [busy, run] = useAction(toast);
  const [edit, setEdit] = useState(null);
  const [errors, setErrors] = useState({});
  const [preview, setPreview] = useState(null);
  const [filter, setFilter] = useState('');

  const typeDef = meta.data?.types.find((t) => t.key === edit?.type);
  const set = (k, v) => setEdit((e) => ({ ...e, [k]: v }));
  const cleanParams = (e) => {
    const p = { ...e.params };
    for (const prm of typeDef?.params || []) {
      if (['list', 'intList'].includes(prm.kind)) {
        const raw = p[prm.name];
        if (typeof raw === 'string') p[prm.name] = raw.split(',').map((x) => x.trim()).filter(Boolean);
        else if (Array.isArray(raw)) p[prm.name] = raw.map((x) => String(x).trim()).filter(Boolean);
      }
    }
    return p;
  };
  const payload = () => ({ ...edit, params: cleanParams(edit), sortOrder: Number(edit.sortOrder) || 0 });
  const after = () => {
    rules.reload(true);
    reloadLookups();
  };

  const save = () => {
    setErrors({});
    run(() => (edit.id ? api.put(`/rules/${edit.id}`, payload()) : api.post('/rules', payload())), (r) => `Rule saved. ${r.revalidated} record(s) re-validated.`)
      .then(() => {
        setEdit(null);
        setPreview(null);
        after();
      })
      .catch((err) => setErrors(err.fields || {}));
  };
  const test = () => {
    setErrors({});
    setPreview(null);
    return run(() => api.post('/rules/preview', payload()))
      .then(setPreview)
      .catch((err) => setErrors(err.fields || {}));
  };
  const toggle = (r) => run(() => api.patch(`/rules/${r.id}/toggle`, { enabled: !r.enabled }), (x) => `${r.code} ${r.enabled ? 'disabled' : 'enabled'}. ${x.revalidated} record(s) re-validated.`).then(after).catch(() => {});
  const remove = (r) => {
    if (!window.confirm(`Delete rule ${r.code}? This cannot be undone.`)) return;
    run(() => api.del(`/rules/${r.id}`), `${r.code} deleted.`).then(after).catch(() => {});
  };

  const shown = rules.data?.filter((r) => !filter || r.category === filter) || [];

  return (
    <>
      <PageHeader
        title="Validation Rules"
        icon="sliders"
        subtitle={isAdmin ? 'The rule catalogue used by the validation engine. Rules are stored in the database and take effect immediately.' : 'The rule catalogue used by the validation engine (read-only for registrar staff).'}
        actions={
          isAdmin && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setPreview(null);
                setErrors({});
                setEdit({ ...BLANK });
              }}
            >
              <i className="bi bi-plus-lg me-1" />
              New rule
            </button>
          )
        }
      />
      <ErrorAlert error={rules.error || meta.error} onRetry={rules.reload} />
      {rules.loading && !rules.data && <Loading />}
      {rules.data && (
        <div className="card">
          <div className="card-header d-flex flex-wrap gap-2 align-items-center">
            <span className="me-auto">
              {rules.data.length} rules · {rules.data.filter((r) => r.enabled).length} enabled
            </span>
            <select className="form-select form-select-sm w-auto" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Category">
              <option value="">All categories</option>
              {meta.data && Object.entries(meta.data.categories).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="table-responsive">
            <table className="table align-middle mb-0">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Rule</th>
                  <th>Category</th>
                  <th>Severity</th>
                  <th>Effect on status</th>
                  <th className="text-center">Open</th>
                  <th>Enabled</th>
                  {isAdmin && <th />}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} className={r.enabled ? '' : 'opacity-50'}>
                    <td className="fw-semibold text-nowrap">{r.code}</td>
                    <td>
                      <div>{r.name}</div>
                      <div className="small text-muted">{r.messageTemplate}</div>
                    </td>
                    <td>{meta.data?.categories[r.category] || r.category}</td>
                    <td>
                      <SeverityBadge severity={r.severity} />
                    </td>
                    <td>
                      <EffectBadge effect={r.statusEffect} />
                    </td>
                    <td className="text-center">{r.openFlags}</td>
                    <td>
                      <div className="form-check form-switch mb-0">
                        <input className="form-check-input" type="checkbox" checked={r.enabled} disabled={!isAdmin || busy} onChange={() => toggle(r)} aria-label={`Enable ${r.code}`} />
                      </div>
                    </td>
                    {isAdmin && (
                      <td className="text-end text-nowrap">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-primary me-1"
                          onClick={() => {
                            setPreview(null);
                            setErrors({});
                            setEdit({ ...r, description: r.description || '' });
                          }}
                        >
                          <i className="bi bi-pencil" />
                        </button>
                        <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => remove(r)} disabled={busy}>
                          <i className="bi bi-trash" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        show={!!edit}
        size="lg"
        static
        title={edit?.id ? `Edit rule ${edit.code}` : 'New validation rule'}
        onClose={() => setEdit(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline-secondary me-auto" disabled={busy} onClick={test}>
              <i className="bi bi-play me-1" />
              Test against records
            </button>
            <button type="button" className="btn btn-outline-secondary" onClick={() => setEdit(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>
              {busy && <Spinner />}
              Save rule
            </button>
          </>
        }
      >
        {edit && meta.data && (
          <>
            <div className="row">
              <div className="col-md-3">
                <Field label="Code" required error={errors.code} help={edit.id ? 'Cannot be changed.' : 'e.g. R-31'}>
                  <input className="form-control" value={edit.code} disabled={!!edit.id} onChange={(e) => set('code', e.target.value.toUpperCase())} />
                </Field>
              </div>
              <div className="col-md-9">
                <Field label="Rule name" required error={errors.name}>
                  <input className="form-control" value={edit.name} onChange={(e) => set('name', e.target.value)} />
                </Field>
              </div>
              <div className="col-md-12">
                <Field label="Check type" required error={errors.type} help={typeDef?.description}>
                  <select
                    className="form-select"
                    value={edit.type}
                    onChange={(e) => {
                      const t = meta.data.types.find((x) => x.key === e.target.value);
                      setEdit((x) => ({ ...x, type: e.target.value, params: {}, category: t?.defaultCategory || x.category }));
                    }}
                  >
                    {meta.data.types.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              {typeDef?.params.map((prm) => (
                <div className={prm.kind === 'fields' || prm.kind === 'condition' ? 'col-12' : 'col-md-6'} key={prm.name}>
                  <Field label={prm.label} required={prm.required}>
                    <ParamInput prm={prm} meta={meta.data} value={edit.params?.[prm.name]} onChange={(v) => set('params', { ...edit.params, [prm.name]: v })} />
                  </Field>
                </div>
              ))}
              <div className="col-md-4">
                <Field label="Category" error={errors.category}>
                  <select className="form-select" value={edit.category} onChange={(e) => set('category', e.target.value)}>
                    {Object.entries(meta.data.categories).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="col-md-3">
                <Field label="Severity" error={errors.severity}>
                  <select className="form-select" value={edit.severity} onChange={(e) => set('severity', e.target.value)}>
                    {meta.data.severities.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="col-md-5">
                <Field label="Effect on record status" error={errors.statusEffect}>
                  <select className="form-select" value={edit.statusEffect} onChange={(e) => set('statusEffect', e.target.value)}>
                    {Object.entries(meta.data.statusEffects).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="col-12">
                <Field
                  label="Explanation shown when the rule fails"
                  required
                  error={errors.messageTemplate}
                  help={
                    typeDef?.variables?.length ? (
                      <>
                        Placeholders:{' '}
                        {typeDef.variables.map((v) => (
                          <code key={v} className="tpl me-1">{`{${v}}`}</code>
                        ))}
                      </>
                    ) : null
                  }
                >
                  <textarea className="form-control" rows={2} value={edit.messageTemplate} onChange={(e) => set('messageTemplate', e.target.value)} />
                </Field>
              </div>
              <div className="col-12">
                <Field label="How to fix (guidance for staff)" required error={errors.guidanceTemplate}>
                  <textarea className="form-control" rows={2} value={edit.guidanceTemplate} onChange={(e) => set('guidanceTemplate', e.target.value)} />
                </Field>
              </div>
              <div className="col-md-8">
                <Field label="Applies to enrollment types" help="Leave all unchecked to apply to every student.">
                  <div className="d-flex flex-wrap gap-3">
                    {meta.data.enrollmentTypes.map((t) => (
                      <div className="form-check" key={t}>
                        <input
                          className="form-check-input"
                          type="checkbox"
                          id={`et-${t}`}
                          checked={edit.enrollmentTypes.includes(t)}
                          onChange={(e) => set('enrollmentTypes', e.target.checked ? [...edit.enrollmentTypes, t] : edit.enrollmentTypes.filter((x) => x !== t))}
                        />
                        <label className="form-check-label" htmlFor={`et-${t}`}>
                          {t}
                        </label>
                      </div>
                    ))}
                  </div>
                </Field>
              </div>
              <div className="col-md-2">
                <Field label="Order">
                  <input type="number" className="form-control" value={edit.sortOrder} onChange={(e) => set('sortOrder', e.target.value)} />
                </Field>
              </div>
              <div className="col-md-2">
                <Field label="Enabled">
                  <div className="form-check form-switch mt-1">
                    <input className="form-check-input" type="checkbox" checked={edit.enabled} onChange={(e) => set('enabled', e.target.checked)} />
                  </div>
                </Field>
              </div>
            </div>
            {preview && (
              <div className="alert alert-info mb-0">
                <strong>Test result on {preview.checked} records:</strong> {preview.tally.FAIL} would fail · {preview.tally.PASS} pass · {preview.tally.UNKNOWN} unknown · {preview.tally.NA} not applicable
                {preview.tally.ERROR > 0 && <span className="text-danger"> · {preview.tally.ERROR} errors</span>}
                {preview.samples.length > 0 && (
                  <ul className="small mb-0 mt-2">
                    {preview.samples.map((s, i) => (
                      <li key={i}>
                        <strong>{s.studentNumber}</strong> {s.name}: {s.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
      </Modal>
    </>
  );
}
