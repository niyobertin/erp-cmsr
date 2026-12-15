/**
 * `pnpm db:backfill-gl` — journal entries for documents approved before the ledger existed (CMSR-71).
 * Idempotent: run it as often as you like.
 */
import { PrismaClient } from '@prisma/client';
import { backfillLedger } from '../modules/accounting/backfill.js';

const db = new PrismaClient();
backfillLedger(db, (message) => console.warn(`skipped ${message}`))
  .then((done) => console.log('Entries created:', done))
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
