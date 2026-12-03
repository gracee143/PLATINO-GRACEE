// Double-submit-cookie CSRF protection. The server issues a random token in a readable
// cookie; the client must echo it in the X-XSRF-TOKEN header on every state-changing request.
// Combined with SameSite=Strict session cookies this blocks cross-site form submissions.

import crypto from 'node:crypto';

export const CSRF_COOKIE = 'XSRF-TOKEN';
export const CSRF_HEADER = 'x-xsrf-token';

export function ensureCsrfCookie(req, res, next) {
  if (!req.cookies?.[CSRF_COOKIE]) {
    const token = crypto.randomBytes(24).toString('hex');
    res.cookie(CSRF_COOKIE, token, { sameSite: 'strict', httpOnly: false, path: '/', secure: process.env.COOKIE_SECURE === 'true' });
    req.cookies = { ...(req.cookies || {}), [CSRF_COOKIE]: token };
  }
  next();
}

export function csrfProtection(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const cookie = req.cookies?.[CSRF_COOKIE];
  const header = req.get(CSRF_HEADER);
  let ok = false;
  if (typeof cookie === 'string' && typeof header === 'string' && cookie.length > 0) {
    const cookieBuf = Buffer.from(cookie, 'utf8');
    const headerBuf = Buffer.from(header, 'utf8');
    ok = cookieBuf.length === headerBuf.length && crypto.timingSafeEqual(cookieBuf, headerBuf);
  }
  if (!ok) {
    return res
      .status(403)
      .json({ error: 'Security token missing or invalid. Please refresh the page and try again.', code: 'CSRF_INVALID' });
  }
  return next();
}
