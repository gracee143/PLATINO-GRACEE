import './config.js';
import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis;

export const prisma = globalForPrisma.__sirmsPrisma ?? new PrismaClient();

if (!globalForPrisma.__sirmsPrisma) globalForPrisma.__sirmsPrisma = prisma;
