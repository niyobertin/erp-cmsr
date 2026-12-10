import { addDaysIso, kigaliDayStart, toKigaliIsoDate } from '@cmsr/shared';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { expireOpenProformas } from '../modules/sales/proforma.service.js';

let timer: NodeJS.Timeout | undefined;
let stopping = false;

async function expireAndSchedule() {
  try {
    const expired = await expireOpenProformas();
    if (expired > 0) logger.info({ count: expired }, 'expired proformas');
  } catch (error) {
    logger.error({ err: error }, 'proforma expiry run failed');
  }
  if (stopping) return;
  const nextMidnight = kigaliDayStart(addDaysIso(toKigaliIsoDate(), 1));
  timer = setTimeout(
    () => void expireAndSchedule(),
    Math.max(1000, nextMidnight.getTime() - Date.now()),
  );
}

function stop() {
  stopping = true;
  if (timer) clearTimeout(timer);
  void prisma.$disconnect().catch((error: unknown) => {
    logger.error({ err: error }, 'proforma expiry worker could not disconnect Prisma');
  });
}

process.once('SIGINT', stop);
process.once('SIGTERM', stop);
void expireAndSchedule();
