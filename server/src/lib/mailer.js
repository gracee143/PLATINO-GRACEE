import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { config } from '../config.js';

let transporter;

function getTransport() {
  if (transporter) return transporter;
  if (config.smtp.host) {
    transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    });
  } else {
    // Log transport: builds the message but does not send it.
    transporter = nodemailer.createTransport({ jsonTransport: true });
  }
  return transporter;
}

/** j***@domain.com - keeps the mail log free of full personal addresses. */
export function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!domain) return '***';
  return `${local.charAt(0)}***@${domain}`;
}

function logMail(to, subject, mode) {
  try {
    fs.mkdirSync(config.logDir, { recursive: true });
    const safeSubject = String(subject || '').replace(/[\r\n\t]+/g, ' ');
    const line = `${new Date().toISOString()}\t${mode}\tto=${maskEmail(to)}\tsubject=${safeSubject}\n`;
    fs.appendFileSync(path.join(config.logDir, 'mail.log'), line);
  } catch {
    /* logging must never break the request */
  }
}

/** Sends an email. Never throws; failures are logged. */
export async function sendMail({ to, subject, text }) {
  if (!to || config.isTest) return false;
  try {
    await getTransport().sendMail({ from: config.smtp.from, to, subject, text });
    logMail(to, subject, config.smtp.host ? 'SENT' : 'LOGGED');
    return true;
  } catch (err) {
    logMail(to, subject, `FAILED(${err.code || 'error'})`);
    return false;
  }
}
