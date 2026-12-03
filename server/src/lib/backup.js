// Database backup and restore through Prisma, so it works for SQLite today and MySQL/PostgreSQL later.
// - JSON backup: portable, restorable from the admin page or `npm run restore -- <file>`.
// - SQL dump:   schema (from the Prisma migrations) + INSERT statements, loadable with the sqlite3 CLI.

import fs from 'node:fs';
import path from 'node:path';
import { Prisma } from '@prisma/client';
import { prisma as defaultPrisma } from '../db.js';
import { SERVER_ROOT } from '../config.js';

/** Model delegates in foreign-key-safe insertion order. */
export const BACKUP_MODELS = [
  'setting',
  'sequence',
  'campus',
  'program',
  'programOffering',
  'user',
  'facultyAssignment',
  'requirement',
  'validationRule',
  'student',
  'studentRequirement',
  'document',
  'validationFlag',
  'validationRun',
  'duplicateReview',
  'statusHistory',
  'notification',
  'auditLog',
];

const modelName = (delegate) => delegate.charAt(0).toUpperCase() + delegate.slice(1);

function modelFields(delegate) {
  const m = Prisma.dmmf.datamodel.models.find((x) => x.name === modelName(delegate));
  if (!m) throw new Error(`Unknown model ${delegate}`);
  return m.fields.filter((f) => f.kind === 'scalar' || f.kind === 'enum');
}

export async function createJsonBackup(db = defaultPrisma) {
  const data = {};
  const counts = {};
  for (const m of BACKUP_MODELS) {
    data[m] = await db[m].findMany({ orderBy: m === 'setting' || m === 'sequence' ? { key: 'asc' } : { id: 'asc' } });
    counts[m] = data[m].length;
  }
  return {
    meta: {
      application: 'CHMSU Student Information and Records Management with Requirements Validation System',
      format: 'sirms-backup',
      version: 1,
      createdAt: new Date().toISOString(),
      counts,
    },
    data,
  };
}

/** Replaces ALL data with the backup contents, inside one transaction. */
export async function restoreJsonBackup(backup, db = defaultPrisma) {
  if (!backup || backup.meta?.format !== 'sirms-backup' || !backup.data || typeof backup.data !== 'object' || Array.isArray(backup.data)) {
    throw new Error('This file is not a valid SIRMS backup.');
  }
  const counts = {};
  await db.$transaction(
    async (tx) => {
      for (const m of [...BACKUP_MODELS].reverse()) await tx[m].deleteMany({});
      for (const m of BACKUP_MODELS) {
        const rows = Array.isArray(backup.data[m]) ? backup.data[m] : [];
        const fields = modelFields(m);
        const dateFields = fields.filter((f) => f.type === 'DateTime').map((f) => f.name);
        const allowed = new Set(fields.map((f) => f.name));
        const clean = rows.map((r) => {
          const o = {};
          for (const [k, v] of Object.entries(r)) {
            if (!allowed.has(k)) continue;
            o[k] = dateFields.includes(k) && v !== null ? new Date(v) : v;
          }
          return o;
        });
        for (let i = 0; i < clean.length; i += 500) {
          await tx[m].createMany({ data: clean.slice(i, i + 500) });
        }
        counts[m] = clean.length;
      }
      for (const m of BACKUP_MODELS) {
        if (m === 'setting' || m === 'sequence') continue;
        const table = modelName(m);
        await tx.$queryRawUnsafe(
          `SELECT setval(pg_get_serial_sequence('"${table}"', 'id'), COALESCE((SELECT MAX("id") FROM "${table}"), 1), (SELECT COUNT(*) > 0 FROM "${table}"))`,
        );
      }
    },
    { timeout: 120000, maxWait: 20000 },
  );
  return counts;
}

function sqlLiteral(v, type) {
  if (v === null || v === undefined) return 'NULL';
  if (type === 'Boolean') return v ? 'TRUE' : 'FALSE';
  if (type === 'Int' || type === 'Float' || type === 'BigInt') return String(Number(v));
  if (type === 'DateTime') return `'${new Date(v).toISOString()}'`;
  return `'${String(v).replace(/'/g, "''")}'`;
}

/** SQL dump for PostgreSQL: schema from Prisma migrations followed by INSERT statements. */
export async function createSqlDump(db = defaultPrisma) {
  const migrationsDir = path.join(SERVER_ROOT, 'prisma', 'migrations');
  const migrations = fs.existsSync(migrationsDir)
    ? fs
        .readdirSync(migrationsDir)
        .filter((d) => fs.existsSync(path.join(migrationsDir, d, 'migration.sql')))
        .sort()
    : [];
  const out = [
    '-- CHMSU Student Information and Records Management with Requirements Validation System',
    `-- SQL dump created ${new Date().toISOString()}`,
    '-- Restore into an EMPTY PostgreSQL database:  psql "$DATABASE_URL" -f this-file.sql',
    '-- (The JSON backup is the recommended format for restoring through the application.)',
    'BEGIN;',
    '',
  ];
  for (const m of migrations) {
    out.push(`-- schema: ${m}`);
    out.push(fs.readFileSync(path.join(migrationsDir, m, 'migration.sql'), 'utf8').trim());
    out.push('');
  }
  for (const m of BACKUP_MODELS) {
    const fields = modelFields(m);
    const rows = await db[m].findMany();
    if (!rows.length) continue;
    const table = modelName(m);
    out.push(`-- data: ${table} (${rows.length} rows)`);
    const cols = fields.map((f) => `"${f.name}"`).join(', ');
    for (const r of rows) {
      out.push(`INSERT INTO "${table}" (${cols}) VALUES (${fields.map((f) => sqlLiteral(r[f.name], f.type)).join(', ')});`);
    }
    if (m !== 'setting' && m !== 'sequence') {
      out.push(`SELECT setval(pg_get_serial_sequence('"${table}"', 'id'), COALESCE((SELECT MAX("id") FROM "${table}"), 1), true);`);
    }
    out.push('');
  }
  out.push('COMMIT;', '');
  return out.join('\n');
}
