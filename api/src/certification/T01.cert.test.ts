import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert(
  'T01',
  'Device initialization',
  '#58',
  async ({ stack, attach, note }) => {
    // Sales are impossible before the device is initialized.
    const item = await stack.item('T01 item');
    const early = await stack.sale(item.id, 1, 1180);
    expect(early.status).toBeGreaterThanOrEqual(400);
    note(`Before initialization a sale is refused (${early.status} ${early.body.error?.code}).`);

    const init = await stack.call('post', `/api/v1/devices/${stack.deviceId}/initialize`).send({});
    expect(init.status, JSON.stringify(init.body)).toBe(200);
    expect(init.body).toMatchObject({ initialized: true });
    const device = await prisma.device.findUniqueOrThrow({ where: { id: stack.deviceId } });
    expect(device.sdcId).toMatch(/^SDC\d{9}$/);
    expect(device.mrcNo).toMatch(/^WIS\d{8}$/);
    const asked = (await stack.simRequests('/initializer/selectInitInfo')).at(-1)!;
    expect(asked.body).toMatchObject({ tin: stack.setup.company.tin, bhfId: '00', dvcSrlNo: device.deviceSerial });
    attach('request.json', asked.body);
    attach('response.json', { resultCd: asked.resultCd ?? '000', sdcId: device.sdcId, mrcNo: device.mrcNo, initializedAt: device.initializedAt });
    note(`selectInitInfo was consumed with the TIN, bhfId and device serial; the CIS stored SDC ${device.sdcId} and MRC ${device.mrcNo}.`);

    // The VSDC installs a TIN/branch once: a second device on it is refused with 902, and initializing the same device again is a 409.
    await stack.call('post', `/api/v1/devices/${stack.deviceId}/initialize`).send({}).expect(409);
    const other = await prisma.device.create({ data: { branchId: stack.setup.hq.id, deviceSerial: `cert-other-${Date.now()}`, vsdcBaseUrl: stack.simUrl } });
    const refused = await stack.call('post', `/api/v1/devices/${other.id}/initialize`).send({});
    expect(refused.status).toBe(409);
    expect(refused.body.error.details).toMatchObject({ rraResultCd: '902' });
    note('A second device for the same TIN/branch is refused with the VSDC code 902 (device installed); re-initializing the same device is a 409.');
  },
  { initialize: false },
);
