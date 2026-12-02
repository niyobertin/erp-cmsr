import { Redis } from 'ioredis';
import { config } from './config.js';
import { logger } from './logger.js';

let client: Redis | null = null;

/**
 * Shared Redis client (VSDC health state). Created on first use. Commands time out after 1 s so a Redis
 * outage degrades to "status from the database only" instead of hanging requests.
 */
export function getRedis(): Redis {
  if (!client) {
    client = new Redis(config.REDIS_URL, { commandTimeout: 1_000, maxRetriesPerRequest: 1 });
    client.on('error', (error) => logger.warn({ err: error }, 'Redis connection error'));
  }
  return client;
}

/** A separate connection for SUBSCRIBE (a subscribed ioredis connection cannot run other commands). */
export function createSubscriber(): Redis {
  const subscriber = new Redis(config.REDIS_URL);
  subscriber.on('error', (error) => logger.warn({ err: error }, 'Redis subscriber error'));
  return subscriber;
}
