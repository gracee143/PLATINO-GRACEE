import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { prisma } from '../db.js';

export const SESSION_COOKIE = 'sirms_session';

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'strict',
  secure: process.env.COOKIE_SECURE === 'true',
  path: '/',
});

/** Issues (or refreshes) the session cookie. Sessions expire after the inactivity timeout. */
export function issueSession(res, user) {
  const token = jwt.sign({ sub: user.id, tv: user.tokenVersion, role: user.role }, config.jwtSecret, {
    expiresIn: `${config.sessionTimeoutMinutes}m`,
  });
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: config.sessionTimeoutMinutes * 60 * 1000 });
}

export function clearSession(res) {
  res.clearCookie(SESSION_COOKIE, cookieOptions());
}

/** Requires a valid session. Loads the user fresh from the database on every request. */
export async function authenticate(req, res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return res.status(401).json({ error: 'Please sign in to continue.', code: 'UNAUTHENTICATED' });
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    clearSession(res);
    return res.status(401).json({ error: 'Your session has expired. Please sign in again.', code: 'SESSION_EXPIRED' });
  }
  const user = await prisma.user.findUnique({ where: { id: Number(payload.sub) } });
  if (!user || !user.active || user.tokenVersion !== payload.tv) {
    clearSession(res);
    return res.status(401).json({ error: 'Your session is no longer valid. Please sign in again.', code: 'SESSION_INVALID' });
  }
  req.user = user;
  // Sliding inactivity timeout. Background polling (notification badge) does not keep a session alive.
  const ageSeconds = Date.now() / 1000 - payload.iat;
  if (req.get('X-Background-Request') !== '1' && ageSeconds > 30) issueSession(res, user);
  return next();
}

/**
 * Blocks normal API use until the user has completed mandatory onboarding steps:
 * changing a temporary password, and (students) acknowledging the privacy notice.
 */
export function requireOnboarded(req, res, next) {
  if (req.user.mustChangePassword) {
    return res.status(403).json({ error: 'You must change your temporary password first.', code: 'PASSWORD_CHANGE_REQUIRED' });
  }
  if (req.user.role === 'STUDENT' && !req.user.privacyAcceptedAt) {
    return res.status(403).json({ error: 'Please read and acknowledge the Data Privacy Notice first.', code: 'PRIVACY_ACK_REQUIRED' });
  }
  return next();
}

export const requireRole =
  (...roles) =>
  (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to access this resource.', code: 'FORBIDDEN' });
    }
    return next();
  };

export function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    role: u.role,
    active: u.active,
    mustChangePassword: u.mustChangePassword,
    privacyAcceptedAt: u.privacyAcceptedAt,
    lastLoginAt: u.lastLoginAt,
  };
}
