/**
 * Electronic journal (CMSR-81, RRA #44, CIS 7.14, Test T19).
 *
 * append() MUST run inside the transaction that marks the document APPROVED (step 33 "Tx B", copies,
 * training, proforma, X/Z reports): if the journal row cannot be written, the whole transaction rolls
 * back and nothing is printed. It locks the device row (FOR UPDATE) so entries of one device chain
 * strictly in order, also for the very first entry: hash = sha256(prevHash + text), prevHash of the
 * first entry = 64 × "0". verify() walks a device's chain and reports the first broken entry.
 */
import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import type { JournalLabel, JournalVerifyDto } from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';

type Tx = Prisma.TransactionClient;

export const GENESIS_HASH = '0'.repeat(64);

export const chainHash = (prevHash: string, text: string): string => createHash('sha256').update(prevHash + text, 'utf8').digest('hex');

export async function append(tx: Tx, input: { deviceId: string; invoiceId?: string | null; label: JournalLabel; text: string }) {
  if (!input.text) throw new AppError(422, 'JOURNAL_TEXT_EMPTY', 'A journal entry needs the printed text');
  const [device] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Device" WHERE "id" = ${input.deviceId}::uuid FOR UPDATE`;
  if (!device) throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found');
  const last = await tx.electronicJournal.findFirst({ where: { deviceId: input.deviceId }, orderBy: { id: 'desc' }, select: { hash: true } });
  const prevHash = last?.hash ?? GENESIS_HASH;
  return tx.electronicJournal.create({
    data: { deviceId: input.deviceId, invoiceId: input.invoiceId ?? null, label: input.label, text: input.text, prevHash, hash: chainHash(prevHash, input.text) },
  });
}

/**
 * Walks the device's chain in id order (optionally only entries created in [from, to)) in pages of
 * 1000. Each entry must point to the previous entry's hash and its own hash must match its text.
 */
export async function verify(deviceId: string, range: { from?: Date; to?: Date } = {}, db: Pick<Tx, 'electronicJournal'> = prisma): Promise<JournalVerifyDto> {
  const where: Prisma.ElectronicJournalWhereInput = {
    deviceId,
    ...(range.from || range.to ? { createdAt: { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) } } : {}),
  };
  const first = await db.electronicJournal.findFirst({ where, orderBy: { id: 'asc' }, select: { id: true } });
  let expectedPrev = GENESIS_HASH;
  if (first) {
    const before = await db.electronicJournal.findFirst({ where: { deviceId, id: { lt: first.id } }, orderBy: { id: 'desc' }, select: { hash: true } });
    expectedPrev = before?.hash ?? GENESIS_HASH;
  }
  let checked = 0;
  let cursor: bigint | undefined;
  for (;;) {
    const rows = await db.electronicJournal.findMany({
      where: { ...where, ...(cursor !== undefined ? { id: { gt: cursor } } : {}) },
      orderBy: { id: 'asc' },
      take: 1000,
      select: { id: true, text: true, prevHash: true, hash: true },
    });
    for (const row of rows) {
      checked += 1;
      if (row.prevHash !== expectedPrev || row.hash !== chainHash(row.prevHash, row.text)) {
        return { deviceId, ok: false, checked, firstBrokenId: row.id.toString(), lastHash: expectedPrev === GENESIS_HASH ? null : expectedPrev };
      }
      expectedPrev = row.hash;
    }
    if (rows.length < 1000) break;
    cursor = rows[rows.length - 1]!.id;
  }
  return { deviceId, ok: true, checked, firstBrokenId: null, lastHash: checked > 0 ? expectedPrev : null };
}
