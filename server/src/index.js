import { config } from './config.js';
import { createApp } from './app.js';
import { prisma } from './db.js';

const app = createApp();

const server = app.listen(config.port, () => {
  console.log(`[api] CHMSU SIRMS API listening on http://localhost:${config.port}`);
  if (config.jwtSecret === 'dev-insecure-secret-change-me') {
    console.warn('[api] WARNING: JWT_SECRET is not set. Run `npm install` or set it in server/.env.');
  }
});

async function shutdown() {
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
