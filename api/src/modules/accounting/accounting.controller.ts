import type { Request, Response } from 'express';
import type { CreateAccount, LedgerQuery, ListEntriesQuery, ManualEntry, SavePostingRules, UpdateAccount } from '@cmsr/shared';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import * as service from './accounting.service.js';

const id = (req: Request) => req.params.id as string;
const ctx = (req: Request): service.Ctx => ({ userId: req.user!.id, companyId: requireCompany(tenantContext(req)), branchId: req.branchId, ip: req.ip });

export async function listAccounts(req: Request, res: Response) {
  res.json(await service.listAccounts(ctx(req)));
}
export async function createAccount(req: Request, res: Response) {
  res.status(201).json(await service.createAccount(req.body as CreateAccount, ctx(req)));
}
export async function updateAccount(req: Request, res: Response) {
  res.json(await service.updateAccount(id(req), req.body as UpdateAccount, ctx(req)));
}
export async function ledger(req: Request, res: Response) {
  res.json(await service.accountLedger(id(req), req.query as unknown as LedgerQuery, ctx(req)));
}
export async function listEntries(req: Request, res: Response) {
  res.json(await service.listEntries(req.query as unknown as ListEntriesQuery, ctx(req)));
}
export async function getEntry(req: Request, res: Response) {
  res.json(await service.getEntry(id(req), ctx(req)));
}
export async function createEntry(req: Request, res: Response) {
  res.status(201).json(await service.createManualEntry(req.body as ManualEntry, ctx(req)));
}
export async function reverseEntry(req: Request, res: Response) {
  res.status(201).json(await service.reverseEntry(id(req), ctx(req)));
}
export async function listRules(req: Request, res: Response) {
  res.json(await service.listPostingRules(ctx(req)));
}
export async function saveRules(req: Request, res: Response) {
  res.json(await service.savePostingRules(req.body as SavePostingRules, ctx(req)));
}
