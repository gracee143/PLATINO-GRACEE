import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { audit, clientIp } from '../lib/audit.js';
import { maskEmail } from '../lib/mailer.js';
import { hashPassword, verifyPassword, passwordPolicyError } from '../lib/password.js';
import { badRequest } from '../lib/errors.js';
import { authenticate, issueSession, clearSession, publicUser, SESSION_COOKIE } from '../middleware/auth.js';
import { getSettings } from '../services/settings.js';

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.loginRateLimitMax,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many failed sign-in attempts from this network. Please wait 15 minutes and try again.' },
});

// Hash compared for unknown accounts so response time does not reveal whether an account exists.
let dummyHash;
const getDummyHash = async () => (dummyHash ??= await hashPassword('not-a-real-account-password'));

router.get('/csrf', (req, res) => res.json({ ok: true }));

/** Public, non-sensitive institution branding for the login screen. */
router.get('/branding', async (req, res) => {
  const [settings, campuses] = await Promise.all([
    getSettings(),
    prisma.campus.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { name: true } }),
  ]);
  res.json({
    institutionName: settings.institutionName,
    institutionShortName: settings.institutionShortName,
    institutionAddress: settings.institutionAddress,
    registrarOffice: settings.registrarOffice,
    campuses: campuses.map((c) => c.name),
    loginMaxAttempts: config.loginMaxAttempts,
    loginLockMinutes: config.loginLockMinutes,
  });
});

router.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = z
    .object({
      email: z.string({ error: 'Email is required.' }).trim().min(1, 'Email is required.').max(200),
      password: z.string({ error: 'Password is required.' }).min(1, 'Password is required.').max(200),
    })
    .parse(req.body || {});
  const ip = clientIp(req);
  const generic = 'Incorrect email or password.';
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });

  if (!user) {
    await verifyPassword(password, await getDummyHash());
    await audit({ action: 'LOGIN_FAILED', summary: `Failed sign-in for unknown account ${maskEmail(email)}`, ip });
    return res.status(401).json({ error: generic });
  }
  if (!user.active) {
    await audit({ userId: user.id, action: 'LOGIN_FAILED', entityType: 'User', entityId: user.id, summary: 'Sign-in attempt on a deactivated account', ip });
    return res.status(403).json({ error: 'This account is deactivated. Please contact the system administrator.' });
  }
  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    const minutes = Math.ceil((user.lockedUntil - now) / 60000);
    await audit({ userId: user.id, action: 'LOGIN_BLOCKED', entityType: 'User', entityId: user.id, summary: 'Sign-in attempt while account is locked', ip });
    return res.status(423).json({
      error: `This account is temporarily locked after too many failed attempts. Try again in ${minutes} minute(s) or ask an administrator to unlock it.`,
      code: 'ACCOUNT_LOCKED',
    });
  }

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    const attempts = user.failedLoginAttempts + 1;
    const lock = attempts >= config.loginMaxAttempts;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: lock ? 0 : attempts,
        lockedUntil: lock ? new Date(now.getTime() + config.loginLockMinutes * 60000) : null,
      },
    });
    await audit({ userId: user.id, action: 'LOGIN_FAILED', entityType: 'User', entityId: user.id, summary: `Failed sign-in (attempt ${attempts} of ${config.loginMaxAttempts})`, ip });
    if (lock) {
      await audit({ userId: user.id, action: 'ACCOUNT_LOCKED', entityType: 'User', entityId: user.id, summary: `Account locked for ${config.loginLockMinutes} minutes after ${config.loginMaxAttempts} failed sign-ins`, ip });
      return res.status(423).json({
        error: `Too many failed attempts. This account is locked for ${config.loginLockMinutes} minutes.`,
        code: 'ACCOUNT_LOCKED',
      });
    }
    return res.status(401).json({ error: generic });
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: now },
  });
  issueSession(res, updated);
  await audit({ userId: user.id, action: 'LOGIN_SUCCESS', entityType: 'User', entityId: user.id, summary: 'Signed in', ip });
  return res.json({ user: publicUser(updated) });
});

router.post('/logout', async (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) {
    try {
      const payload = jwt.verify(token, config.jwtSecret);
      const userId = Number(payload.sub);
      if (Number.isInteger(userId) && userId > 0) {
        if (Number.isInteger(payload.tv)) {
          await prisma.user.updateMany({
            where: { id: userId, tokenVersion: payload.tv },
            data: { tokenVersion: { increment: 1 } },
          });
        }
        await audit({ userId, action: 'LOGOUT', entityType: 'User', entityId: userId, summary: 'Signed out', ip: clientIp(req) });
      }
    } catch {
      /* expired or invalid cookie still gets cleared */
    }
  }
  clearSession(res);
  res.json({ ok: true });
});

router.get('/me', authenticate, async (req, res) => {
  const settings = await getSettings();
  let student = null;
  if (req.user.role === 'STUDENT') {
    const s = await prisma.student.findFirst({ where: { userId: req.user.id, deletedAt: null }, select: { id: true, studentNumber: true } });
    student = s;
  }
  res.json({
    user: publicUser(req.user),
    student,
    sessionTimeoutMinutes: config.sessionTimeoutMinutes,
    settings: {
      institutionName: settings.institutionName,
      institutionShortName: settings.institutionShortName,
      registrarOffice: settings.registrarOffice,
      activeAcademicYear: settings.activeAcademicYear,
      activeSemester: settings.activeSemester,
    },
  });
});

router.post('/change-password', authenticate, async (req, res) => {
  const { currentPassword, newPassword } = z
    .object({ currentPassword: z.string().min(1, 'Enter your current password.'), newPassword: z.string().min(1, 'Enter a new password.') })
    .parse(req.body || {});
  if (!(await verifyPassword(currentPassword, req.user.passwordHash))) {
    throw badRequest('Your current password is incorrect.');
  }
  const policy = passwordPolicyError(newPassword);
  if (policy) throw badRequest(policy);
  if (currentPassword === newPassword) throw badRequest('The new password must be different from the current password.');
  const updated = await prisma.user.update({
    where: { id: req.user.id },
    data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false, tokenVersion: { increment: 1 } },
  });
  issueSession(res, updated);
  await audit({ userId: req.user.id, action: 'PASSWORD_CHANGE', entityType: 'User', entityId: req.user.id, summary: 'Changed own password', ip: clientIp(req) });
  res.json({ user: publicUser(updated) });
});

router.get('/privacy-notice', authenticate, async (req, res) => {
  const settings = await getSettings();
  res.json({ text: settings.privacyNotice, acceptedAt: req.user.privacyAcceptedAt });
});

router.post('/accept-privacy', authenticate, async (req, res) => {
  const updated = await prisma.user.update({ where: { id: req.user.id }, data: { privacyAcceptedAt: new Date() } });
  await audit({ userId: req.user.id, action: 'PRIVACY_ACKNOWLEDGED', entityType: 'User', entityId: req.user.id, summary: 'Acknowledged the Data Privacy Notice', ip: clientIp(req) });
  res.json({ user: publicUser(updated) });
});

export default router;
