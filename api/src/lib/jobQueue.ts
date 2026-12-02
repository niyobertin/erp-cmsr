import { JOB_QUEUES, type RraSyncJob } from '@cmsr/shared';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { config } from './config.js';
import { logger } from './logger.js';

let rraSyncQueue: Queue<RraSyncJob> | null = null;

function queue(): Queue<RraSyncJob> {
  if (!rraSyncQueue) {
    const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
    connection.on('error', (error) => logger.warn({ err: error }, 'Job queue Redis error'));
    rraSyncQueue = new Queue<RraSyncJob>(JOB_QUEUES.rraSync, { connection });
  }
  return rraSyncQueue;
}

/**
 * Asks the worker to run an RRA sync (e.g. the codes sync right after a device is initialized).
 * Never throws: a Redis outage only delays the sync until the next scheduled run. Tests skip it.
 */
export async function requestRraSync(job: RraSyncJob): Promise<void> {
  if (config.NODE_ENV === 'test') return;
  try {
    await Promise.race([
      queue().add(`${job.kind}:${job.reason}`, job, { removeOnComplete: 100, removeOnFail: 100, attempts: 3, backoff: { type: 'exponential', delay: 30_000 } }),
      new Promise((_resolve, reject) => setTimeout(() => reject(new Error('Queue timeout')), 2_000).unref()),
    ]);
  } catch (error) {
    logger.warn({ err: error, job }, 'Could not queue the RRA sync; the scheduled run will catch up');
  }
}
