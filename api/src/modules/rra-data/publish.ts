import { NOTICES, type NoticeNewEvent } from '@cmsr/shared';
import { config } from '../../lib/config.js';
import { logger } from '../../lib/logger.js';
import { getRedis } from '../../lib/redis.js';

/**
 * Publishes "notice.new" on Redis; the realtime relay (lib/realtime.ts) forwards it to the company's
 * socket room. The worker publishes on the same channel. Never throws; tests skip it.
 */
export async function publishNewNotice(event: NoticeNewEvent): Promise<void> {
  if (config.NODE_ENV === 'test') return;
  try {
    await getRedis().publish(NOTICES.channel, JSON.stringify(event));
  } catch (error) {
    logger.warn({ err: error, noticeNo: event.noticeNo }, 'Could not publish notice.new; clients catch up on their next poll');
  }
}
