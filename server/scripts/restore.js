// Restores a JSON backup downloaded from Admin > Backup & Restore.
// Usage (from the project root):  npm run restore -- path/to/chmsu-sirms-backup.json
import fs from 'node:fs';
import path from 'node:path';
import { prisma } from '../src/db.js';
import { restoreJsonBackup } from '../src/lib/backup.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: npm run restore -- <backup.json>');
  process.exit(1);
}
const full = path.resolve(process.env.INIT_CWD || process.cwd(), file);
if (!fs.existsSync(full)) {
  console.error(`File not found: ${full}`);
  process.exit(1);
}
try {
  const backup = JSON.parse(fs.readFileSync(full, 'utf8'));
  console.log(`[restore] Restoring backup created ${backup.meta?.createdAt || '(unknown date)'} …`);
  const counts = await restoreJsonBackup(backup);
  await prisma.auditLog.create({ data: { action: 'BACKUP_RESTORED', summary: `Database restored from ${path.basename(full)} using the command line.`, details: JSON.stringify(counts) } });
  console.log('[restore] Done. Rows restored per table:');
  for (const [k, v] of Object.entries(counts)) console.log(`  ${k.padEnd(20)} ${v}`);
  console.log('[restore] Note: uploaded document files are not part of the database backup; restore the server/uploads folder separately.');
} catch (err) {
  console.error(`[restore] FAILED (no changes were made): ${err.message}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
