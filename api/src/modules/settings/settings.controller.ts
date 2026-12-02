import type { Request, Response } from 'express';
import type { SettingKey, UpdateSettingInput } from '@cmsr/shared';
import { tenantContext as context } from '../../lib/tenant.js';
import * as service from './settings.service.js';

export async function getSettings(req: Request, res: Response) {
  res.json({ data: await service.getSettings(context(req)) });
}

export async function updateSetting(req: Request, res: Response) {
  const { value, reason } = req.body as UpdateSettingInput;
  res.json(await service.updateSetting(req.params.key as SettingKey, value, reason, context(req)));
}

export async function listTaxRates(_req: Request, res: Response) {
  res.json({ data: await service.listTaxRates() });
}

export async function getVersion(req: Request, res: Response) {
  res.json(await service.getVersion(context(req)));
}
