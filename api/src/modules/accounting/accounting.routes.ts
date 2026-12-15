import { Router } from 'express';
import {
  ACCOUNTING_PERMISSIONS,
  ACCOUNTING_READ_PERMISSIONS,
  createAccountSchema,
  ledgerQuerySchema,
  listEntriesQuerySchema,
  manualEntrySchema,
  savePostingRulesSchema,
  updateAccountSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { branchScope } from '../../middleware/branchScope.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './accounting.controller.js';

const idParams = z.object({ id: z.string().uuid() });
const read = () => requirePermission(...ACCOUNTING_READ_PERMISSIONS);
const write = () => requirePermission(...ACCOUNTING_PERMISSIONS);

/** /api/v1/accounts (CMSR-71): the chart of accounts. Deactivated, never deleted. */
export const accountsRouter: Router = Router();
accountsRouter.get('/', read(), controller.listAccounts);
accountsRouter.post('/', write(), validate({ body: createAccountSchema }), audit('CREATE', 'Account'), controller.createAccount);
accountsRouter.patch('/:id', write(), validate({ params: idParams, body: updateAccountSchema }), audit('UPDATE', 'Account'), controller.updateAccount);
accountsRouter.get('/:id/ledger', read(), validate({ params: idParams, query: ledgerQuerySchema }), controller.ledger);

/** /api/v1/journal-entries: the double-entry journal. Posted entries never change; correct with a reversal. */
export const journalEntriesRouter: Router = Router();
journalEntriesRouter.get('/', read(), validate({ query: listEntriesQuerySchema }), controller.listEntries);
journalEntriesRouter.get('/:id', read(), validate({ params: idParams }), controller.getEntry);
journalEntriesRouter.post('/', write(), branchScope, validate({ body: manualEntrySchema }), audit('CREATE', 'JournalEntry'), controller.createEntry);
journalEntriesRouter.post('/:id/reverse', write(), branchScope, validate({ params: idParams }), audit('CREATE', 'JournalEntry'), controller.reverseEntry);

/** /api/v1/posting-rules: which account each kind of posting uses. */
export const postingRulesRouter: Router = Router();
postingRulesRouter.get('/', read(), controller.listRules);
postingRulesRouter.put('/', write(), validate({ body: savePostingRulesSchema }), audit('UPDATE', 'PostingRule'), controller.saveRules);
