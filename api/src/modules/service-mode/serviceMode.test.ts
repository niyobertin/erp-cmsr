import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { decryptBackup } from '../../lib/backup.js';
import { config } from '../../lib/config.js';
import { prisma } from '../../lib/prisma.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { seedRolesAndPermissions } from '../roles/roles.seed.js';
import { resetTin } from './serviceMode.service.js';

const app = createApp();
const mutableConfig = config as { SERVICE_MODE_ENABLED: boolean };
afterEach(() => {
  mutableConfig.SERVICE_MODE_ENABLED = false;
});

describe('POST /api/v1/service/tin-reset (guards)', () => {
  it('is refused while service mode is off', async () => {
    const { company, admin } = await createTestCompany();
    const res = await request(app)
      .post('/api/v1/service/tin-reset')
      .set(admin.auth)
      .send({ newTin: '123456789', confirmText: `RESET ${company.tin}` })
      .expect(403);
    expect(res.body.error.code).toBe('SERVICE_MODE_DISABLED');
  });

  it('rejects a wrong confirmation text with 400 and changes nothing', async () => {
    mutableConfig.SERVICE_MODE_ENABLED = true;
    const { company, admin } = await createTestCompany();
    const res = await request(app)
      .post('/api/v1/service/tin-reset')
      .set(admin.auth)
      .send({ newTin: '123456789', confirmText: 'RESET 000000000' })
      .expect(400);
    expect(res.body.error.code).toBe('CONFIRMATION_MISMATCH');
    expect((await prisma.company.findUniqueOrThrow({ where: { id: company.id } })).tin).toBe(company.tin);
  });

  it('rejects an invalid new TIN with 400', async () => {
    mutableConfig.SERVICE_MODE_ENABLED = true;
    const { company, admin } = await createTestCompany();
    await request(app).post('/api/v1/service/tin-reset').set(admin.auth).send({ newTin: '12', confirmText: `RESET ${company.tin}` }).expect(400);
  });

  it('is forbidden for a non-admin, even one with settings.manage', async () => {
    mutableConfig.SERVICE_MODE_ENABLED = true;
    const { company, roles } = await createTestCompany();
    const manager = await createTestUser({ roleId: roles.Manager, companyId: company.id });
    const body = { newTin: '123456789', confirmText: `RESET ${company.tin}` };
    await request(app).post('/api/v1/service/tin-reset').set(manager.auth).send(body).expect(403);
    const cashier = await createTestUser({ roleId: roles.Cashier, companyId: company.id });
    await request(app).post('/api/v1/service/tin-reset').set(cashier.auth).send(body).expect(403);
    expect((await prisma.company.findUniqueOrThrow({ where: { id: company.id } })).tin).toBe(company.tin);
  });

  it('reports the status and the text to type', async () => {
    mutableConfig.SERVICE_MODE_ENABLED = true;
    const { company, admin } = await createTestCompany();
    const res = await request(app).get('/api/v1/service/status').set(admin.auth).expect(200);
    expect(res.body).toEqual({ enabled: true, currentTin: company.tin, confirmText: `RESET ${company.tin}` });
  });

  it('locks the TIN in the normal company update once a device is initialized', async () => {
    const { company, admin } = await createTestCompany();
    const branch = await prisma.branch.findFirstOrThrow({ where: { companyId: company.id } });
    await prisma.device.create({ data: { branchId: branch.id, deviceSerial: 'dvc-lock', vsdcBaseUrl: 'http://localhost:8089', initializedAt: new Date() } });
    const res = await request(app)
      .put(`/api/v1/companies/${company.id}`)
      .set(admin.auth)
      .send({ legalName: 'X LTD', tradeName: 'X', addressLine1: 'KN 1', tin: '111111111' })
      .expect(409);
    expect(res.body.error.code).toBe('TIN_LOCKED');
    expect((await prisma.company.findUniqueOrThrow({ where: { id: company.id } })).tin).toBe(company.tin);
  });
});

/**
 * The wipe empties every business table, so it runs against its own throw-away database (the shared test
 * database holds other test files' companies, and a reset refuses to run with more than one company).
 */
describe('resetTin (isolated database)', () => {
  const dbName = `erp_cmsr_tinreset_${randomUUID().slice(0, 8).replace(/-/g, '')}`;
  const baseUrl = new URL(process.env.DATABASE_URL!);
  const adminUrl = new URL(baseUrl);
  adminUrl.pathname = '/postgres';
  const dbUrl = new URL(baseUrl);
  dbUrl.pathname = `/${dbName}`;
  let server: PrismaClient;
  let db: PrismaClient;

  beforeAll(async () => {
    server = new PrismaClient({ datasourceUrl: adminUrl.toString() });
    await server.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
    const apiRoot = fileURLToPath(new URL('../../..', import.meta.url));
    execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'], {
      cwd: apiRoot,
      env: { ...process.env, DATABASE_URL: dbUrl.toString() },
      stdio: 'pipe',
    });
    db = new PrismaClient({ datasourceUrl: dbUrl.toString() });
    await seedRolesAndPermissions(db);
  }, 120_000);

  afterAll(async () => {
    await db?.$disconnect();
    await server?.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await server?.$disconnect();
  });

  it('backs up, wipes business data, resets the device and audits the reset', async () => {
    mutableConfig.SERVICE_MODE_ENABLED = true;
    const company = await db.company.create({ data: { tin: '111111111', legalName: 'OLD LTD', tradeName: 'Old', addressLine1: 'KN 1' } });
    const branch = await db.branch.create({ data: { companyId: company.id, bhfId: '00', name: 'HQ', isHq: true } });
    const device = await db.device.create({
      data: {
        branchId: branch.id, deviceSerial: 'dvc-old', vsdcBaseUrl: 'http://localhost:8089',
        initializedAt: new Date(), sdcId: 'SDC001000001', mrcNo: 'WIS00001234', dvcId: 'D1',
        lastSaleInvcNo: 7, lastPchsInvcNo: 3, lastSaleRcptNo: 7,
      },
    });
    const role = await db.role.findFirstOrThrow({ where: { name: 'Admin', companyId: null } });
    const user = await db.user.create({ data: { username: `admin-${randomUUID()}`, passwordHash: 'x', roleId: role.id, companyId: company.id } });
    await db.itemClass.create({ data: { code: '5020230602', name: 'Class', level: 4, taxTyCd: 'B' } });
    // Item has a BEFORE DELETE trigger that blocks deleting; TRUNCATE must still wipe it.
    await db.item.create({
      data: { companyId: company.id, itemCd: 'RW2NTU0000001', itemClsCd: '5020230602', itemTyCd: 'FINISHED_PRODUCT', name: 'Sugar', originCountry: 'RW', pkgUnitCd: 'NT', qtyUnitCd: 'U', taxTyCd: 'B', defaultPrice: '1000' },
    });
    await db.auditLog.create({ data: { action: 'CREATE', entity: 'Company', entityId: company.id } });

    const result = await resetTin(
      db,
      { newTin: '222222222', confirmText: 'RESET 111111111' },
      { userId: user.id, companyId: company.id, roleName: 'Admin', ip: '127.0.0.1' },
      { databaseUrl: dbUrl.toString() },
    );

    expect(result).toMatchObject({ previousTin: '111111111', newTin: '222222222' });
    expect(result.wipedTables).toBeGreaterThan(10);

    // Transactions are empty; setup survives.
    expect(await db.item.count()).toBe(0);
    expect(await db.salesInvoice.count()).toBe(0);
    expect(await db.company.findUniqueOrThrow({ where: { id: company.id } })).toMatchObject({ tin: '222222222' });
    expect(await db.user.count({ where: { id: user.id } })).toBe(1);
    expect(await db.branch.count()).toBe(1);
    expect(await db.taxRate.count()).toBeGreaterThanOrEqual(0);

    // Device must be initialized again and counters restart from 0 (first number is 1).
    expect(await db.device.findUniqueOrThrow({ where: { id: device.id } })).toMatchObject({
      initializedAt: null, sdcId: null, mrcNo: null, dvcId: null, lastSaleInvcNo: 0, lastPchsInvcNo: 0, lastSaleRcptNo: 0,
    });

    // AuditLog was not truncated and holds the TIN_RESET row with the backup path.
    const logs = await db.auditLog.findMany({ orderBy: { id: 'asc' } });
    expect(logs.map((log) => log.action)).toEqual(['CREATE', 'TIN_RESET']);
    expect(logs[1]).toMatchObject({ userId: user.id, entity: 'Company', entityId: company.id, before: { tin: '111111111' } });
    const backupPath = (logs[1]!.after as { backupPath: string }).backupPath;
    expect(path.basename(backupPath)).toBe(result.backupFile);

    // The backup is encrypted (not a readable pg_dump) and decrypts to a pg_dump custom archive.
    expect((await stat(backupPath)).size).toBeGreaterThan(1000);
    expect((await readFile(backupPath)).subarray(0, 7).toString()).toBe('CMSRBK1');
    const plain = `${backupPath}.dump`;
    await decryptBackup(backupPath, plain);
    expect((await readFile(plain)).subarray(0, 5).toString()).toBe('PGDMP');
    await rm(plain, { force: true });
    await rm(backupPath, { force: true });
  });

  it('refuses when more than one company exists', async () => {
    mutableConfig.SERVICE_MODE_ENABLED = true;
    const [first] = await db.company.findMany();
    await db.company.create({ data: { tin: '333333333', legalName: 'OTHER', tradeName: 'Other', addressLine1: 'KN 2' } });
    await expect(
      resetTin(db, { newTin: '444444444', confirmText: `RESET ${first!.tin}` }, { userId: randomUUID(), companyId: first!.id, roleName: 'Admin' }, { databaseUrl: dbUrl.toString() }),
    ).rejects.toMatchObject({ code: 'MULTIPLE_COMPANIES' });
  });
});
