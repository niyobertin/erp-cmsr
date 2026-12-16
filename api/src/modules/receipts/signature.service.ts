/**
 * Signature storage and receipt counters (CMSR-60, RRA #50, #51).
 *
 * saveFromSaveSales runs inside the transaction that marks the invoice APPROVED (step 33, "Tx B"):
 *  - stores the VSDC answer insert-only (InvoiceSignature), with the QR payload built from it, so a
 *    copy reprints exactly what the VSDC signed;
 *  - moves the local counter mirror: ReceiptCounter(deviceId, label).lastNo for the receipt type and
 *    Device.lastSaleRcptNo for the total counter. Both rows are locked (FOR UPDATE). Counters step by
 *    1; when the VSDC number is not lastNo + 1, the VSDC wins: the mirror takes its value, a warning is
 *    logged and the mismatch is audited (reason COUNTER_MISMATCH).
 */
import type { Prisma } from '@prisma/client';
import { fromVsdcDateTime } from '@cmsr/shared';
import { buildQrPayload, type ReceiptLabel } from '@cmsr/receipt-renderer';
import type { SaveSalesResponse } from '@cmsr/vsdc-types';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';

type Tx = Prisma.TransactionClient;

/** Labels whose receipts carry internal data, a signature and a QR code. */
const SIGNED: readonly ReceiptLabel[] = ['NS', 'NR', 'CS', 'CR'];

export type SaveSignatureInput = {
  invoiceId: string;
  deviceId: string;
  label: ReceiptLabel;
  /** The full saveSales response envelope ({ resultCd, resultMsg, resultDt, data }). */
  response: { resultCd: string; resultMsg?: string; resultDt?: string; data: SaveSalesResponse | null };
  userId?: string;
};

export type CounterMismatch = { counter: 'label' | 'total'; expected: number; received: number };

function invalid(message: string): AppError {
  return new AppError(502, 'VSDC_RESPONSE_INVALID', `The VSDC answer cannot be stored: ${message}`);
}

/** Locks (creating if needed) the counter row and returns its lastNo. */
async function lockLabelCounter(tx: Tx, deviceId: string, label: ReceiptLabel): Promise<number> {
  await tx.$executeRaw`
    INSERT INTO "ReceiptCounter" ("deviceId", "label", "lastNo", "updatedAt") VALUES (${deviceId}::uuid, ${label}, 0, now())
    ON CONFLICT ("deviceId", "label") DO NOTHING`;
  const [row] = await tx.$queryRaw<{ lastNo: number }[]>`
    SELECT "lastNo" FROM "ReceiptCounter" WHERE "deviceId" = ${deviceId}::uuid AND "label" = ${label} FOR UPDATE`;
  return row!.lastNo;
}

export async function saveFromSaveSales(tx: Tx, input: SaveSignatureInput) {
  const data = input.response.data;
  if (input.response.resultCd !== '000' || !data) throw invalid(`result ${input.response.resultCd} is not a signature`);
  const rcptNo = Number(data.rcptNo);
  const totRcptNo = Number(data.totRcptNo);
  if (!Number.isInteger(rcptNo) || rcptNo < 1 || !Number.isInteger(totRcptNo) || totRcptNo < 1) throw invalid('receipt counters are missing');
  const vsdcIssuedAt = fromVsdcDateTime(data.vsdcRcptPbctDate);
  if (!vsdcIssuedAt) throw invalid(`vsdcRcptPbctDate "${data.vsdcRcptPbctDate}" is not yyyyMMddHHmmss`);
  if (!data.sdcId || !data.mrcNo) throw invalid('sdcId / mrcNo are missing');
  const signed = SIGNED.includes(input.label);
  if (signed && (!data.intrlData || !data.rcptSign)) throw invalid('internal data or signature is missing');

  // Counters: label mirror, then the device total. Same order everywhere, so tills never deadlock.
  const mismatches: CounterMismatch[] = [];
  const lastLabel = await lockLabelCounter(tx, input.deviceId, input.label);
  if (rcptNo !== lastLabel + 1) mismatches.push({ counter: 'label', expected: lastLabel + 1, received: rcptNo });
  const [device] = await tx.$queryRaw<{ lastSaleRcptNo: number }[]>`
    SELECT "lastSaleRcptNo" FROM "Device" WHERE "id" = ${input.deviceId}::uuid FOR UPDATE`;
  if (!device) throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found');
  if (totRcptNo !== device.lastSaleRcptNo + 1) mismatches.push({ counter: 'total', expected: device.lastSaleRcptNo + 1, received: totRcptNo });

  const note = mismatches.map((m) => `${m.counter === 'label' ? input.label : 'total'} expected ${m.expected}, VSDC sent ${m.received}`).join('; ');
  await tx.receiptCounter.update({
    where: { deviceId_label: { deviceId: input.deviceId, label: input.label } },
    data: { lastNo: rcptNo, ...(mismatches.length ? { mismatchAt: new Date(), mismatchNote: note.slice(0, 200) } : {}) },
  });
  await tx.device.update({ where: { id: input.deviceId }, data: { lastSaleRcptNo: totRcptNo } });
  if (mismatches.length) {
    logger.warn({ deviceId: input.deviceId, label: input.label, invoiceId: input.invoiceId, mismatches }, 'Receipt counter mismatch: the VSDC numbers win');
    await auditService.record(tx, {
      userId: input.userId,
      action: 'UPDATE',
      entity: 'ReceiptCounter',
      entityId: `${input.deviceId}:${input.label}`,
      before: { lastNo: lastLabel, lastSaleRcptNo: device.lastSaleRcptNo },
      after: { lastNo: rcptNo, lastSaleRcptNo: totRcptNo },
      reason: `COUNTER_MISMATCH: ${note}`,
    });
  }

  const qrPayload = signed
    ? buildQrPayload({
        vsdcIssuedAt,
        sdcId: data.sdcId,
        rcptNo,
        totRcptNo,
        label: input.label,
        internalData: data.intrlData!,
        receiptSignature: data.rcptSign!,
      })
    : null;
  const signature = await tx.invoiceSignature.create({
    data: {
      invoiceId: input.invoiceId,
      deviceId: input.deviceId,
      label: input.label,
      rcptNo,
      totRcptNo,
      internalData: data.intrlData ?? null,
      receiptSign: data.rcptSign ?? null,
      vsdcIssuedAt,
      sdcId: data.sdcId,
      mrcNo: data.mrcNo,
      qrPayload,
      rawResponse: input.response as unknown as Prisma.InputJsonValue,
      // The clock now, under the device row lock taken above, not the transaction's start (the column default):
      // a Z report holding that lock either includes this receipt or closes before this time (CMSR-76).
      createdAt: new Date(),
    },
  });
  return { signature, mismatches };
}
