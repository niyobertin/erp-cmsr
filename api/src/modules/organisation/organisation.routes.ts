import { Router } from 'express';
import { PERMISSIONS, createBranchSchema, createCompanySchema, updateBranchSchema, updateCompanyWithTinSchema } from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './organisation.controller.js';

const idParams = z.object({ id: z.string().uuid() });
const manage = requirePermission(PERMISSIONS.SETTINGS_MANAGE);
const read = () => requirePermission(PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW);

/** Company-level setup (CMSR-19). Not branch-scoped: it configures the branches themselves. */
export const companiesRouter: Router = Router();
companiesRouter.get('/', read(), controller.listCompanies);
companiesRouter.post('/', manage, validate({ body: createCompanySchema }), audit('CREATE', 'Company'), controller.createCompany);
companiesRouter.get('/:id', read(), validate({ params: idParams }), controller.getCompany);
companiesRouter.put(
  '/:id',
  manage,
  validate({ params: idParams, body: updateCompanyWithTinSchema }),
  audit('UPDATE', 'Company'),
  controller.updateCompany,
);
companiesRouter.delete('/:id', manage, validate({ params: idParams }), controller.deleteCompany);
companiesRouter.get('/:id/branches', read(), validate({ params: idParams }), controller.listBranches);
companiesRouter.post(
  '/:id/branches',
  manage,
  validate({ params: idParams, body: createBranchSchema }),
  audit('CREATE', 'Branch'),
  controller.createBranch,
);

export const branchesRouter: Router = Router();
branchesRouter.put(
  '/:id',
  manage,
  validate({ params: idParams, body: updateBranchSchema }),
  audit('UPDATE', 'Branch'),
  controller.updateBranch,
);
