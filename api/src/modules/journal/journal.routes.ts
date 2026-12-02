import { Router } from 'express';
import { JOURNAL_PERMISSIONS, exportJournalQuerySchema, listJournalQuerySchema, verifyJournalQuerySchema } from '@cmsr/shared';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './journal.controller.js';

const read = () => requirePermission(...JOURNAL_PERMISSIONS);

/**
 * /api/v1/audit/journal — electronic journal (CMSR-81). Read-only: entries are written only by
 * journal.service.append() inside the approving transaction; there is no mutating route.
 */
export const journalRouter: Router = Router();
journalRouter.get('/', read(), validate({ query: listJournalQuerySchema }), controller.list);
journalRouter.get('/devices', read(), controller.devices);
journalRouter.get('/verify', read(), validate({ query: verifyJournalQuerySchema }), controller.verifyChain);
journalRouter.get('/export', read(), validate({ query: exportJournalQuerySchema }), controller.exportZip);
journalRouter.get('/:id', read(), validate({ params: z.object({ id: z.string().regex(/^\d{1,18}$/, 'Unknown journal entry') }) }), controller.get);
