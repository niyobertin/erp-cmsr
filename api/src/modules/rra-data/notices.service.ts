import type { Notice } from '@prisma/client';
import type { CompanySyncResultDto, ListNoticesQuery, NoticeDto, NoticeListDto } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, requireCompany, type TenantContext } from '../../lib/tenant.js';
import { runOnDevice, type RraDataContext } from './device.js';
import { publishNewNotice } from './publish.js';
import { syncNotices } from './rraData.sync.js';

export function noticeDto(notice: Notice): NoticeDto {
  return {
    noticeNo: notice.noticeNo,
    title: notice.title,
    content: notice.content,
    detailUrl: notice.detailUrl,
    registrarName: notice.registrarName,
    registeredAt: notice.registeredAt.toISOString(),
    readAt: notice.readAt?.toISOString() ?? null,
  };
}

/** Downloads new RRA notices for the caller's company through its device (active branch first). */
export async function sync(ctx: RraDataContext): Promise<CompanySyncResultDto> {
  const companyId = requireCompany(ctx);
  return runOnDevice('notices', companyId, ctx, (db, vsdc) =>
    syncNotices(db, vsdc, { companyId, userId: ctx.userId, ip: ctx.ip, onNewNotice: publishNewNotice }),
  );
}

export async function unreadCount(ctx: { companyId: string | null }): Promise<number> {
  return prisma.notice.count({ where: { companyId: companyFilter(ctx), readAt: null } });
}

/** Newest first. */
export async function list(query: ListNoticesQuery, ctx: { companyId: string | null }): Promise<NoticeListDto> {
  const companyId = companyFilter(ctx);
  const where = { companyId, ...(query.unread === undefined ? {} : { readAt: query.unread ? null : { not: null } }) };
  const [rows, total, unread] = await Promise.all([
    prisma.notice.findMany({ where, orderBy: [{ registeredAt: 'desc' }, { noticeNo: 'desc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    prisma.notice.count({ where }),
    unreadCount(ctx),
  ]);
  return { data: rows.map(noticeDto), page: query.page, pageSize: query.pageSize, total, unread };
}

/**
 * Marks a notice read for the company (idempotent: the first readAt is kept, and only that change is
 * audited). 404 for an unknown notice or another company's.
 */
export async function markRead(noticeNo: number, ctx: TenantContext): Promise<NoticeDto> {
  const companyId = companyFilter(ctx);
  return prisma.$transaction(async (tx) => {
    const notice = await tx.notice.findUnique({ where: { companyId_noticeNo: { companyId, noticeNo } } });
    if (!notice) throw new AppError(404, 'NOTICE_NOT_FOUND', 'Notice not found');
    if (notice.readAt) return noticeDto(notice);
    const updated = await tx.notice.update({ where: { id: notice.id }, data: { readAt: new Date() } });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'Notice',
      entityId: notice.id,
      before: { noticeNo, readAt: null },
      after: { noticeNo, readAt: updated.readAt?.toISOString() },
      ip: ctx.ip,
    });
    return noticeDto(updated);
  });
}
