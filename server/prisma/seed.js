// Seeds the database with demo data: `npm run seed` (from the project root or server/).
import { prisma } from '../src/db.js';
import { seedDatabase } from '../src/seed/seedDatabase.js';
import { STAFF, STUDENT_PASSWORD } from '../src/seed/seedData.js';

const started = Date.now();
try {
  const result = await seedDatabase(prisma, { log: (m) => console.log(`[seed] ${m}`) });
  console.log(`[seed] Done in ${((Date.now() - started) / 1000).toFixed(1)}s.\n`);
  console.log('Demo accounts');
  console.log('-------------');
  for (const u of STAFF) console.log(`${u.role.padEnd(10)} ${u.email.padEnd(28)} ${u.password}`);
  const demo = [
    ['a1', 'Complete record'],
    ['e1', 'Incomplete (missing documents)'],
    ['e9', 'For Verification (documents uploaded)'],
    ['d1', 'Flagged (invalid email format)'],
  ];
  for (const [tag, label] of demo) console.log(`STUDENT    ${result.logins[tag].padEnd(40)} ${STUDENT_PASSWORD}   <- ${label}`);
  console.log(`\nAll ${Object.keys(result.logins).length} student accounts use the password ${STUDENT_PASSWORD} (see Admin > Users for the full list).`);
} catch (err) {
  console.error('[seed] FAILED:', err);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
