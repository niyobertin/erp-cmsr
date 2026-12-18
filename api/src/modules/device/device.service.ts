import { Prisma } from '@prisma/client';
import { requireTin } from '../../lib/tin.js';
import type { DeviceDto, DeviceEnvironment, createDeviceSchema, updateDeviceSchema } from '@cmsr/shared';
import { z } from 'zod';
import * as auditService from '../../lib/auditService.js';
import { config } from '../../lib/config.js';
import { AppError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, type TenantContext } from '../../lib/tenant.js';

export type ServiceContext = TenantContext;
type CreateDevice = z.output<typeof createDeviceSchema>;
type UpdateDevice = z.output<typeof updateDeviceSchema>;

const deviceInclude = { branch: { include: { company: true } } } as const;
type DeviceRow = Prisma.DeviceGetPayload<{ include: typeof deviceInclude }>;

function toDto(device: DeviceRow): DeviceDto {
  return {
    id: device.id,
    branchId: device.branchId,
    branchName: device.branch.name,
    bhfId: device.branch.bhfId,
    companyId: device.branch.companyId,
    companyName: device.branch.company.legalName,
    tin: device.branch.company.tin,
    deviceSerial: device.deviceSerial,
    vsdcBaseUrl: device.vsdcBaseUrl,
    environment: device.environment as DeviceEnvironment,
    initialized: device.initializedAt !== null,
    initializedAt: device.initializedAt?.toISOString() ?? null,
    dvcId: device.dvcId,
    sdcId: device.sdcId,
    mrcNo: device.mrcNo,
    lastSaleInvcNo: device.lastSaleInvcNo,
    lastPchsInvcNo: device.lastPchsInvcNo,
    lastSaleRcptNo: device.lastSaleRcptNo,
    lastRraContactAt: device.lastRraContactAt?.toISOString() ?? null,
    salesBlockedReason: device.salesBlockedReason,
    active: device.active,
    createdAt: device.createdAt.toISOString(),
  };
}

/** Audit snapshot. sdcId/mrcNo are masked by auditService; device keys are never part of the row. */
function snapshot(device: DeviceRow) {
  return {
    deviceSerial: device.deviceSerial,
    vsdcBaseUrl: device.vsdcBaseUrl,
    environment: device.environment,
    dvcId: device.dvcId,
    sdcId: device.sdcId,
    mrcNo: device.mrcNo,
    lastSaleInvcNo: device.lastSaleInvcNo,
    lastPchsInvcNo: device.lastPchsInvcNo,
    lastSaleRcptNo: device.lastSaleRcptNo,
    initializedAt: device.initializedAt,
  };
}

/** Devices of another company's branch, or of a branch that does not exist, answer 404. */
const ownDevice = (id: string, ctx: ServiceContext) => ({ id, branch: { companyId: companyFilter(ctx) } });

export async function listBranchDevices(branchId: string, ctx: ServiceContext): Promise<DeviceDto[]> {
  const branch = await prisma.branch.findFirst({ where: { id: branchId, companyId: companyFilter(ctx) }, select: { id: true } });
  if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found');
  const devices = await prisma.device.findMany({ where: { branchId }, include: deviceInclude, orderBy: { createdAt: 'asc' } });
  return devices.map(toDto);
}

export async function getDevice(id: string, ctx: ServiceContext): Promise<DeviceDto> {
  const device = await prisma.device.findFirst({ where: ownDevice(id, ctx), include: deviceInclude });
  if (!device) throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found');
  return toDto(device);
}

/** Registers a device for a branch before VSDC initialization (first-run wizard). */
export async function createDevice(branchId: string, input: CreateDevice, ctx: ServiceContext): Promise<DeviceDto> {
  try {
    return await prisma.$transaction(async (tx) => {
      const branch = await tx.branch.findFirst({ where: { id: branchId, companyId: companyFilter(ctx) } });
      if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found');
      if (!branch.active) throw new AppError(422, 'BRANCH_INACTIVE', 'Reactivate the branch before adding a device');
      const device = await tx.device.create({ data: { ...input, branchId }, include: deviceInclude });
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'CREATE',
        entity: 'Device',
        entityId: device.id,
        after: snapshot(device),
        ip: ctx.ip,
      });
      return toDto(device);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(409, 'DEVICE_SERIAL_TAKEN', 'This branch already has a device with this serial number');
    }
    throw error;
  }
}

/**
 * Changes the VSDC address, and before initialization also the serial and environment. The address may change
 * afterwards because the VSDC computer can move; the serial and environment are what RRA registered.
 */
export async function updateDevice(id: string, input: UpdateDevice, ctx: ServiceContext): Promise<DeviceDto> {
  try {
    return await prisma.$transaction(async (tx) => {
      const before = await tx.device.findFirst({ where: ownDevice(id, ctx), include: deviceInclude });
      if (!before) throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found');
      const changesIdentity = (input.deviceSerial !== undefined && input.deviceSerial !== before.deviceSerial) || (input.environment !== undefined && input.environment !== before.environment);
      if (before.initializedAt && changesIdentity) {
        throw new AppError(409, 'DEVICE_ALREADY_INITIALIZED', 'The serial number and environment cannot change after the device is initialized; only the VSDC address can');
      }
      const after = await tx.device.update({ where: { id }, data: input, include: deviceInclude });
      await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'Device', entityId: id, before: snapshot(before), after: snapshot(after), ip: ctx.ip });
      return toDto(after);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(409, 'DEVICE_SERIAL_TAKEN', 'This branch already has a device with this serial number');
    }
    throw error;
  }
}

/* ---------- Device initialization (CMSR-29) ---------- */

/**
 * The part of the selectInitInfo response we keep. Unknown keys (intrlKey, signKey, cmcKey) are
 * stripped by zod: the VSDC keeps the keys, and they are never stored or logged here.
 */
const initInfoSchema = z.object({
  tin: z.string().nullish(),
  taxprNm: z.string().nullish(),
  bhfId: z.string().nullish(),
  prvncNm: z.string().nullish(),
  dstrtNm: z.string().nullish(),
  sctrNm: z.string().nullish(),
  locDesc: z.string().nullish(),
  mgrNm: z.string().nullish(),
  mgrTelNo: z.string().nullish(),
  mgrEmail: z.string().nullish(),
  dvcId: z.string().min(1).max(20),
  sdcId: z.string().max(12).nullish(),
  mrcNo: z.string().max(11).nullish(),
  lastSaleInvcNo: z.coerce.number().int().nonnegative().nullish(),
  lastPchsInvcNo: z.coerce.number().int().nonnegative().nullish(),
  lastSaleRcptNo: z.coerce.number().int().nonnegative().nullish(),
});

const initResponseSchema = z.object({
  resultCd: z.string(),
  resultMsg: z.string().optional().default(''),
  data: z.object({ info: z.unknown() }).nullish(),
});

/** RRA result codes for initialization, mapped to HTTP errors (AGENTS.md §6). */
const INIT_ERRORS: Record<string, [number, string, string]> = {
  '901': [422, 'DEVICE_NOT_VALID', 'This device serial is not registered with RRA for this TIN and branch.'],
  '902': [409, 'DEVICE_ALREADY_INSTALLED', 'This device is already installed. Use the existing installation or ask RRA to reset it.'],
  '903': [422, 'ONLY_VSDC_DEVICE', 'Only a VSDC device can be initialized on this server.'],
};

async function callSelectInitInfo(baseUrl: string, body: { tin: string; bhfId: string; dvcSrlNo: string }) {
  const url = `${baseUrl.replace(/\/+$/, '')}/initializer/selectInitInfo`;
  let response: globalThis.Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.VSDC_TIMEOUT_MS),
    });
  } catch (error) {
    logger.warn({ err: error, url }, 'VSDC initialization request failed');
    throw new AppError(503, 'VSDC_UNAVAILABLE', 'The VSDC did not answer. Check the VSDC address and that the VSDC is running.');
  }
  const parsed = initResponseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new AppError(502, 'VSDC_BAD_RESPONSE', `The VSDC returned an unexpected response (HTTP ${response.status}).`);
  return parsed.data;
}

/**
 * Calls /initializer/selectInitInfo with the device's TIN + bhfId + serial. The VSDC call happens
 * with no DB transaction open; on result 000 one transaction stores dvcId, sdcId, mrcNo and the
 * counters, fills empty branch details from RRA, and writes the audit entry. Sales stay blocked
 * (requireInitializedDevice) until this succeeds.
 */
export async function initializeDevice(id: string, ctx: ServiceContext): Promise<DeviceDto> {
  const device = await prisma.device.findFirst({ where: ownDevice(id, ctx), include: deviceInclude });
  if (!device) throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found');
  if (device.initializedAt) throw new AppError(409, 'DEVICE_ALREADY_INITIALIZED', 'This device is already initialized');
  if (!device.active) throw new AppError(422, 'DEVICE_INACTIVE', 'This device is deactivated');

  const { branch } = device;
  const result = await callSelectInitInfo(device.vsdcBaseUrl, {
    tin: requireTin(branch.company.tin),
    bhfId: branch.bhfId,
    dvcSrlNo: device.deviceSerial,
  });

  if (result.resultCd !== '000') {
    const [status, code, message] = INIT_ERRORS[result.resultCd] ?? [502, 'VSDC_ERROR', `The VSDC refused the request: ${result.resultMsg}`];
    throw new AppError(status, code, message, { rraResultCd: result.resultCd, rraResultMsg: result.resultMsg });
  }

  const info = initInfoSchema.safeParse(result.data?.info);
  if (!info.success) throw new AppError(502, 'VSDC_BAD_RESPONSE', 'The VSDC accepted the device but returned incomplete device information.');
  const data = info.data;
  if (data.tin && data.tin !== branch.company.tin) {
    throw new AppError(422, 'VSDC_TIN_MISMATCH', `The VSDC is registered for TIN ${data.tin}, not ${branch.company.tin}.`);
  }

  // Branch details from RRA fill only fields that are still empty.
  const fill = (current: string | null, incoming: string | null | undefined) => (current || !incoming ? undefined : incoming);
  const branchUpdate = {
    province: fill(branch.province, data.prvncNm),
    district: fill(branch.district, data.dstrtNm),
    sector: fill(branch.sector, data.sctrNm),
    location: fill(branch.location, data.locDesc),
    managerName: fill(branch.managerName, data.mgrNm),
    managerTel: fill(branch.managerTel, data.mgrTelNo),
    managerEmail: fill(branch.managerEmail, data.mgrEmail),
  };

  return prisma.$transaction(async (tx) => {
    // Guard against two concurrent initializations of the same device.
    const claimed = await tx.device.updateMany({
      where: { id, initializedAt: null },
      data: {
        dvcId: data.dvcId,
        sdcId: data.sdcId ?? null,
        mrcNo: data.mrcNo ?? null,
        lastSaleInvcNo: data.lastSaleInvcNo ?? 0,
        lastPchsInvcNo: data.lastPchsInvcNo ?? 0,
        lastSaleRcptNo: data.lastSaleRcptNo ?? 0,
        initializedAt: new Date(),
        lastHealthOkAt: new Date(),
        lastRraContactAt: new Date(),
      },
    });
    if (claimed.count === 0) throw new AppError(409, 'DEVICE_ALREADY_INITIALIZED', 'This device is already initialized');
    if (Object.values(branchUpdate).some((value) => value !== undefined)) {
      await tx.branch.update({ where: { id: branch.id }, data: branchUpdate });
    }
    const after = await tx.device.findUniqueOrThrow({ where: { id }, include: deviceInclude });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'Device',
      entityId: id,
      before: snapshot(device),
      after: snapshot(after),
      reason: 'VSDC device initialization',
      ip: ctx.ip,
    });
    return toDto(after);
  });
}
