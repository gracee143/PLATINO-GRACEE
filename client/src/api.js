// Thin fetch wrapper: same-origin cookies, CSRF header on state-changing requests,
// JSON handling and global handling of expired sessions.

export class ApiError extends Error {
  constructor(status, body) {
    super((body && body.error) || `Request failed (${status})`);
    this.status = status;
    this.body = body || {};
    this.fields = body?.fields || null;
    this.code = body?.code || null;
  }
}

const handlers = { unauthorized: null, onboarding: null };
export const setApiHandlers = (h) => Object.assign(handlers, h);

export function getCookie(name) {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name.replace(/[-.]/g, '\\$&')}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

export async function ensureCsrf() {
  if (!getCookie('XSRF-TOKEN')) await fetch('/api/auth/csrf', { credentials: 'same-origin' });
}

async function request(method, url, { body, form, background, raw } = {}) {
  const headers = {};
  if (background) headers['X-Background-Request'] = '1';
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res;
  try {
    if (method !== 'GET') {
      await ensureCsrf();
      headers['X-XSRF-TOKEN'] = getCookie('XSRF-TOKEN') || '';
    }
    res = await fetch(`/api${url}`, { method, headers, body: payload, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, { error: 'Cannot reach the server. Check your connection and try again.' });
  }
  if (raw && res.ok) return res;
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json().catch(() => null) : await res.text();
  if (!res.ok) {
    const err = new ApiError(res.status, typeof data === 'object' ? data : { error: data || res.statusText });
    if (res.status === 401 && !url.startsWith('/auth/login') && handlers.unauthorized) handlers.unauthorized(err);
    if (res.status === 403 && ['PASSWORD_CHANGE_REQUIRED', 'PRIVACY_ACK_REQUIRED'].includes(err.code) && handlers.onboarding) {
      handlers.onboarding(err.code);
    }
    throw err;
  }
  return data;
}

export const api = {
  get: (url, opts) => request('GET', url, opts),
  post: (url, body) => request('POST', url, { body }),
  put: (url, body) => request('PUT', url, { body }),
  patch: (url, body) => request('PATCH', url, { body }),
  del: (url, body) => request('DELETE', url, { body }),
  upload: (url, file, fields = {}) => {
    const form = new FormData();
    form.append('file', file);
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    return request('POST', url, { form });
  },
};

/** Builds a query string from an object, skipping empty values. */
export function qs(params) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== '') p.set(k, v);
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** Downloads a file from the API (CSV/PDF/backup) using the current session. */
export async function download(url) {
  const res = await request('GET', url, { raw: true });
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') || '';
  const m = /filename="([^"]+)"/.exec(cd);
  const name = m ? m[1] : 'download';
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 2000);
}

/** Opens an uploaded document in a new tab (authorization is checked by the server). */
export function openDocument(id) {
  window.open(`/api/documents/${id}/file`, '_blank', 'noopener');
}
