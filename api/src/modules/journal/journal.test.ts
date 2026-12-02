import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { computeLine, computeTotals } from '@cmsr/tax-engine';
import { renderText } from '@cmsr/receipt-renderer';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { GENESIS_HASH, append, chainHash, verify } from './journal.service.js';

const app = createApp();
type Company = Awaited<ReturnType<typeof createTestCompany>>;
let company: Company;
let auditor: Awaited<ReturnType<typeof createTestUser>>;

async function deviceFor(owner: Company) {
  return prisma.device.create({
    data: { branchId: owner.hq.id, deviceSerial: `jr-${randomUUID().slice(0, 8)}`, vsdcBaseUrl: 'http://127.0.0.1:1', initializedAt: new Date() },
  });
}

const write = (deviceId: string, text: string, label: 'NS' | 'X' = 'NS') => prisma.$transaction((tx) => append(tx, { deviceId, label, text }));

beforeAll(async () => {
  company = await createTestCompany('JOURNAL TEST LTD');
  auditor = await createTestUser({ companyId: company.company.id, roleId: company.roles.Auditor, branchIds: [company.hq.id] });
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('hash chain (CMSR-81)', () => {
  it('chains 5 entries from the genesis hash and verifies them', async () => {
    const device = await deviceFor(company);
    const rows = [];
    for (let n = 1; n <= 5; n += 1) rows.push(await write(device.id, `receipt ${n}\nTOTAL ${n}.00`));
    expect(rows[0]!.prevHash).toBe(GENESIS_HASH);
    for (let n = 1; n < 5; n += 1) expect(rows[n]!.prevHash).toBe(rows[n - 1]!.hash);
    expect(rows[4]!.hash).toBe(chainHash(rows[3]!.hash, 'receipt 5\nTOTAL 5.00'));
    expect(await verify(device.id)).toEqual({ deviceId: device.id, ok: true, checked: 5, firstBrokenId: null, lastHash: rows[4]!.hash });
  });

  it('detects a manually edited entry and reports its id', async () => {
    const device = await deviceFor(company);
    const rows = [];
    for (let n = 1; n <= 5; n += 1) rows.push(await write(device.id, `entry ${n}`));
    const tampered = rows[2]!;
    // Simulate someone bypassing the protection (owner disables the trigger).
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('ALTER TABLE "ElectronicJournal" DISABLE TRIGGER "ElectronicJournal_immutable"');
      await tx.$executeRaw`UPDATE "ElectronicJournal" SET "text" = 'entry 3 — changed total' WHERE "id" = ${tampered.id}`;
      await tx.$executeRawUnsafe('ALTER TABLE "ElectronicJournal" ENABLE TRIGGER "ElectronicJournal_immutable"');
    });
    const result = await verify(device.id);
    expect(result).toMatchObject({ ok: false, firstBrokenId: tampered.id.toString(), checked: 3 });
  });

  it('blocks UPDATE and DELETE at database level', async () => {
    const device = await deviceFor(company);
    const row = await write(device.id, 'immutable');
    await expect(prisma.$executeRaw`UPDATE "ElectronicJournal" SET "text" = 'x' WHERE "id" = ${row.id}`).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`DELETE FROM "ElectronicJournal" WHERE "id" = ${row.id}`).rejects.toThrow(/append-only/);
  });

  it('keeps one chain when two tills append to the same device at once', async () => {
    const device = await deviceFor(company);
    await Promise.all(Array.from({ length: 8 }, (_, n) => write(device.id, `parallel ${n}`)));
    expect(await verify(device.id)).toMatchObject({ ok: true, checked: 8 });
    const geneses = await prisma.electronicJournal.count({ where: { deviceId: device.id, prevHash: GENESIS_HASH } });
    expect(geneses).toBe(1);
  });

  it('rolls back with the transaction: no approved document without its journal row', async () => {
    const device = await deviceFor(company);
    await expect(
      prisma.$transaction(async (tx) => {
        await append(tx, { deviceId: device.id, label: 'NS', text: 'will roll back' });
        throw new Error('signature step failed');
      }),
    ).rejects.toThrow('signature step failed');
    expect(await prisma.electronicJournal.count({ where: { deviceId: device.id } })).toBe(0);
    await expect(write(device.id, '')).rejects.toMatchObject({ code: 'JOURNAL_TEXT_EMPTY' });
  });

  it('stores the receipt text byte for byte as renderText printed it', async () => {
    const device = await deviceFor(company);
    const rates = { A: 0, B: 18, C: 0, D: 0 };
    const line = computeLine({ qty: 1, unitPrice: '1180.00', taxTyCd: 'B' }, rates);
    const text = renderText({
      label: 'NS',
      company: { tradeName: 'JOURNAL SHOP', legalName: 'JOURNAL SHOP LTD', address: ['KN 1 St, Kigali', '', ''], tin: '999991130' },
      branch: { topMessage: 'Muraho', bottomMessage: 'Murakoze' },
      lines: [{ name: 'Fanta 50cl — orange', unitPrice: '1180', qty: 1, total: line.totalAmt, taxLabel: 'B' }],
      totals: computeTotals([line], rates),
      activeRates: [{ code: 'B', name: '18%', rate: 18 }],
      payments: [{ label: 'CASH', amount: line.totalAmt }],
      sdc: { date: new Date(), sdcId: 'SDC010000005', rcptNo: 1, totRcptNo: 1, internalData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY', signature: 'TQZMKL57AGBMSTPO', qr: 'qr' },
      cis: { receiptNo: 1, date: new Date(), mrc: 'WIS01006230', version: 'ERP-CMSR 1.0.0' },
      width: 40,
    });
    const row = await write(device.id, text);
    const stored = await request(app).get(`/api/v1/audit/journal/${row.id}`).set(auditor.auth).expect(200);
    expect(Buffer.from(stored.body.text, 'utf8').equals(Buffer.from(text, 'utf8'))).toBe(true);
    expect(stored.body.hash).toBe(chainHash(GENESIS_HASH, text));
  });
});

describe('journal routes', () => {
  it('lists, filters, verifies and isolates companies (audit.view)', async () => {
    const device = await deviceFor(company);
    await write(device.id, 'list me 1\nCASH 10.00');
    await write(device.id, 'X REPORT', 'X');
    const list = await request(app).get(`/api/v1/audit/journal?deviceId=${device.id}`).set(auditor.auth).expect(200);
    expect(list.body.total).toBe(2);
    expect(list.body.data[0]).toMatchObject({ label: 'X', preview: 'X REPORT' });
    expect((await request(app).get(`/api/v1/audit/journal?deviceId=${device.id}&label=NS`).set(auditor.auth).expect(200)).body.total).toBe(1);
    const today = new Date().toISOString().slice(0, 10);
    expect((await request(app).get(`/api/v1/audit/journal?deviceId=${device.id}&from=2000-01-01&to=2000-01-02`).set(auditor.auth).expect(200)).body.total).toBe(0);
    expect((await request(app).get(`/api/v1/audit/journal?deviceId=${device.id}&from=${today}`).set(auditor.auth).expect(200)).body.total).toBeGreaterThanOrEqual(1);

    const verified = await request(app).get(`/api/v1/audit/journal/verify?deviceId=${device.id}`).set(auditor.auth).expect(200);
    expect(verified.body).toMatchObject({ ok: true, checked: 2 });

    const cashier = await createTestUser({ companyId: company.company.id, roleId: company.roles.Cashier, branchIds: [company.hq.id] });
    await request(app).get('/api/v1/audit/journal').set(cashier.auth).expect(403);
    const stranger = await createTestCompany('OTHER JOURNAL LTD');
    await request(app).get(`/api/v1/audit/journal/verify?deviceId=${device.id}`).set(stranger.admin.auth).expect(404);
    await request(app).get(`/api/v1/audit/journal/${list.body.data[0].id}`).set(stranger.admin.auth).expect(404);
    expect((await request(app).get('/api/v1/audit/journal').set(stranger.admin.auth).expect(200)).body.total).toBe(0);
  });

  it('exports a zip with the texts and a manifest, and audits the export', async () => {
    const device = await deviceFor(company);
    await write(device.id, 'export me');
    const response = await request(app)
      .get(`/api/v1/audit/journal/export?deviceId=${device.id}`)
      .set(auditor.auth)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(response.headers['content-type']).toBe('application/zip');
    expect(response.headers['content-disposition']).toMatch(/attachment; filename="electronic-journal-/);
    const zip = response.body as Buffer;
    expect(zip.subarray(0, 2).toString()).toBe('PK');
    expect(zip.includes(Buffer.from('manifest.csv'))).toBe(true);
    expect(zip.includes(Buffer.from(`${device.deviceSerial}/`))).toBe(true);
    const audit = await prisma.auditLog.findFirst({ where: { entity: 'ElectronicJournal', entityId: device.id, action: 'EXPORT' } });
    expect(audit).not.toBeNull();
  });
});
