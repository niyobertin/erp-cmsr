import type { Request, Response } from 'express';
import archiver from 'archiver';
import type { Prisma } from '@prisma/client';
import { kigaliDayStart, toVsdcDateTime, type JournalEntryDetailDto, type JournalEntryDto, type JournalLabel, type JournalListDto, type ListJournalQuery } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, tenantContext } from '../../lib/tenant.js';
import { verify } from './journal.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function range(from?: string, to?: string): { gte?: Date; lt?: Date } | undefined {
  if (!from && !to) return undefined;
  return { ...(from ? { gte: kigaliDayStart(from) } : {}), ...(to ? { lt: new Date(kigaliDayStart(to).getTime() + DAY_MS) } : {}) };
}

type Row = Prisma.ElectronicJournalGetPayload<{ include: { device: { select: { deviceSerial: true } } } }>;

function toDto(row: Row): JournalEntryDto {
  const preview = row.text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('[') && !/^-+$/.test(line))
    .slice(0, 3)
    .join(' · ');
  return {
    id: row.id.toString(),
    deviceId: row.deviceId,
    deviceSerial: row.device.deviceSerial,
    invoiceId: row.invoiceId,
    label: row.label as JournalLabel,
    preview: preview.slice(0, 160),
    prevHash: row.prevHash,
    hash: row.hash,
    createdAt: row.createdAt.toISOString(),
  };
}

async function assertDevice(deviceId: string, companyId: string | null) {
  const device = await prisma.device.findFirst({ where: { id: deviceId, branch: { companyId: companyFilter({ companyId }) } }, select: { id: true } });
  if (!device) throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found');
}

export async function list(req: Request, res: Response) {
  const query = req.query as unknown as ListJournalQuery;
  const ctx = tenantContext(req);
  const where: Prisma.ElectronicJournalWhereInput = {
    device: { branch: { companyId: companyFilter(ctx) } },
    ...(query.deviceId ? { deviceId: query.deviceId } : {}),
    ...(query.label ? { label: query.label } : {}),
    ...(range(query.from, query.to) ? { createdAt: range(query.from, query.to) } : {}),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.electronicJournal.count({ where }),
    prisma.electronicJournal.findMany({
      where,
      include: { device: { select: { deviceSerial: true } } },
      orderBy: { id: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  const body: JournalListDto = { data: rows.map(toDto), page: query.page, pageSize: query.pageSize, total };
  res.json(body);
}

export async function get(req: Request, res: Response) {
  const ctx = tenantContext(req);
  const id = BigInt(req.params.id as string);
  const row = await prisma.electronicJournal.findFirst({
    where: { id, device: { branch: { companyId: companyFilter(ctx) } } },
    include: { device: { select: { deviceSerial: true } } },
  });
  if (!row) throw new AppError(404, 'JOURNAL_ENTRY_NOT_FOUND', 'Journal entry not found');
  const body: JournalEntryDetailDto = { ...toDto(row), text: row.text };
  res.json(body);
}

export async function verifyChain(req: Request, res: Response) {
  const deviceId = (req.query as { deviceId: string }).deviceId;
  await assertDevice(deviceId, tenantContext(req).companyId);
  res.json(await verify(deviceId));
}

/**
 * GET /audit/journal/export?from=&to=&deviceId=: a .zip with one .txt per entry (exact text) and
 * manifest.csv (id, device, label, invoice, created, prevHash, hash). The export is audited (EXPORT).
 */
export async function exportZip(req: Request, res: Response) {
  const ctx = tenantContext(req);
  const query = req.query as { from?: string; to?: string; deviceId?: string };
  if (query.deviceId) await assertDevice(query.deviceId, ctx.companyId);
  const where: Prisma.ElectronicJournalWhereInput = {
    device: { branch: { companyId: companyFilter(ctx) } },
    ...(query.deviceId ? { deviceId: query.deviceId } : {}),
    ...(range(query.from, query.to) ? { createdAt: range(query.from, query.to) } : {}),
  };
  const count = await prisma.electronicJournal.count({ where });
  await prisma.$transaction((tx) =>
    auditService.record(tx, {
      userId: ctx.userId,
      action: 'EXPORT',
      entity: 'ElectronicJournal',
      entityId: query.deviceId ?? 'all-devices',
      after: { from: query.from ?? null, to: query.to ?? null, entries: count },
      ip: ctx.ip,
    }),
  );

  const name = `electronic-journal-${query.from ?? 'start'}-${query.to ?? toVsdcDateTime().slice(0, 8)}.zip`;
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  const zip = archiver('zip', { zlib: { level: 9 } });
  zip.on('error', (error) => res.destroy(error));
  zip.pipe(res);
  const manifest = ['id,deviceSerial,label,invoiceId,createdAt,prevHash,hash'];
  let cursor: bigint | undefined;
  for (;;) {
    const rows = await prisma.electronicJournal.findMany({
      where: { ...where, ...(cursor !== undefined ? { id: { gt: cursor } } : {}) },
      include: { device: { select: { deviceSerial: true } } },
      orderBy: { id: 'asc' },
      take: 500,
    });
    for (const row of rows) {
      const file = `${row.device.deviceSerial}/${row.id.toString().padStart(10, '0')}-${row.label}.txt`;
      zip.append(row.text, { name: file });
      manifest.push([row.id.toString(), row.device.deviceSerial, row.label, row.invoiceId ?? '', row.createdAt.toISOString(), row.prevHash, row.hash].join(','));
    }
    if (rows.length < 500) break;
    cursor = rows[rows.length - 1]!.id;
  }
  zip.append(`${manifest.join('\n')}\n`, { name: 'manifest.csv' });
  await zip.finalize();
}

/** GET /audit/journal/devices: the company's initialized devices (filter and "Verify chain" picker). */
export async function devices(req: Request, res: Response) {
  const rows = await prisma.device.findMany({
    where: { initializedAt: { not: null }, branch: { companyId: companyFilter(tenantContext(req)) } },
    select: { id: true, deviceSerial: true, branch: { select: { name: true, bhfId: true } } },
    orderBy: [{ branch: { bhfId: 'asc' } }, { deviceSerial: 'asc' }],
  });
  res.json({ data: rows.map((row) => ({ id: row.id, deviceSerial: row.deviceSerial, branchName: row.branch.name, bhfId: row.branch.bhfId })) });
}
