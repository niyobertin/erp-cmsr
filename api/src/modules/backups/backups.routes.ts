import { Router, type Request, type Response } from 'express';
import { BACKUP_READ_PERMISSIONS, BACKUP_WRITE_PERMISSIONS } from '@cmsr/shared';
import { audit } from '../../middleware/audit.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import * as service from './backups.service.js';

/** /api/v1/backups — nightly encrypted backups and the weekly restore test (CMSR-82). Instance-wide, so no branch scope. */
export const backupsRouter: Router = Router();
backupsRouter.get('/', requirePermission(...BACKUP_READ_PERMISSIONS), async (_req: Request, res: Response) => {
  res.json(await service.status());
});
backupsRouter.post('/run', requirePermission(...BACKUP_WRITE_PERMISSIONS), audit('CREATE', 'BackupRun'), async (req: Request, res: Response) => {
  res.status(201).json(await service.runBackup('MANUAL', req.user!.id));
});
backupsRouter.post('/restore-test', requirePermission(...BACKUP_WRITE_PERMISSIONS), audit('CREATE', 'BackupRun'), async (req: Request, res: Response) => {
  res.status(201).json(await service.runRestoreTest('MANUAL', req.user!.id));
});
