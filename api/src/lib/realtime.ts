import type { Server as HttpServer } from 'node:http';
import { INVOICES, NOTICES, OUTBOX, PERMISSIONS, VSDC_HEALTH, type InvoiceApprovedEvent, type NoticeNewEvent, type OutboxDeadEvent, type VsdcHealthDto } from '@cmsr/shared';
import { Server } from 'socket.io';
import { findUserForRequest, verifyAccessToken } from './authService.js';
import { config } from './config.js';
import { logger } from './logger.js';
import { getRolePermissions } from './permissionCache.js';
import { createSubscriber } from './redis.js';

/**
 * socket.io on the API server. Namespace /events: the client authenticates with its access token
 * (`io('/events', { auth: { token } })`) and joins one room per assigned branch. VSDC status changes
 * published by the worker on Redis are relayed as "vsdc.status" to the device's branch room. New RRA
 * notices (CMSR-27) are relayed as "notice.new" to the company room every user of the company joins.
 */
export function attachRealtime(httpServer: HttpServer) {
  const io = new Server(httpServer, { cors: { origin: config.CORS_ORIGINS, credentials: true } });
  const events = io.of(VSDC_HEALTH.namespace);

  events.use(async (socket, next) => {
    const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : null;
    const payload = token ? verifyAccessToken(token) : null;
    if (!payload) return next(new Error('UNAUTHORIZED'));
    try {
      const user = await findUserForRequest(payload.sub);
      if (!user?.active) return next(new Error('UNAUTHORIZED'));
      socket.data.branchIds = user.branches.map((row) => row.branchId);
      socket.data.companyId = user.companyId;
      // Managers (settings.manage or reports.all) also get outbox alerts for their branches (CMSR-31).
      const held = await getRolePermissions(user.roleId);
      socket.data.manager = held.has(PERMISSIONS.SETTINGS_MANAGE) || held.has(PERMISSIONS.REPORTS_ALL);
      next();
    } catch (error) {
      next(error as Error);
    }
  });

  events.on('connection', (socket) => {
    if (socket.data.companyId) void socket.join(NOTICES.companyRoom(socket.data.companyId as string));
    for (const branchId of socket.data.branchIds as string[]) {
      void socket.join(VSDC_HEALTH.branchRoom(branchId));
      if (socket.data.manager) void socket.join(OUTBOX.managersRoom(branchId));
    }
  });

  const subscriber = createSubscriber();
  void subscriber.subscribe(VSDC_HEALTH.channel, OUTBOX.deadChannel, NOTICES.channel, INVOICES.channel);
  subscriber.on('message', (channel, message) => {
    if (channel === NOTICES.channel) {
      try {
        const event = JSON.parse(message) as NoticeNewEvent;
        events.to(NOTICES.companyRoom(event.companyId)).emit(NOTICES.event, event);
      } catch (error) {
        logger.warn({ err: error }, 'Ignored a malformed notice.new message');
      }
      return;
    }
    if (channel === INVOICES.channel) {
      // A signed sale (CMSR-50): tills and back offices of the branch refresh their lists.
      try {
        const event = JSON.parse(message) as InvoiceApprovedEvent;
        events.to(VSDC_HEALTH.branchRoom(event.branchId)).emit(INVOICES.event, event);
      } catch (error) {
        logger.warn({ err: error }, 'Ignored a malformed invoice.approved message');
      }
      return;
    }
    if (channel === OUTBOX.deadChannel) {
      try {
        const event = JSON.parse(message) as OutboxDeadEvent;
        events.to(OUTBOX.managersRoom(event.branchId)).emit(OUTBOX.deadEvent, event);
      } catch (error) {
        logger.warn({ err: error }, 'Ignored a malformed outbox.dead message');
      }
      return;
    }
    if (channel !== VSDC_HEALTH.channel) return;
    try {
      const dto = JSON.parse(message) as VsdcHealthDto;
      events.to(VSDC_HEALTH.branchRoom(dto.branchId)).emit(VSDC_HEALTH.event, dto);
    } catch (error) {
      logger.warn({ err: error }, 'Ignored a malformed vsdc.status message');
    }
  });

  return {
    io,
    async close() {
      await subscriber.quit();
      await io.close();
    },
  };
}
