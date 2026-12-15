import { Router } from 'express';
import { PAYROLL_APPROVE_PERMISSIONS, PAYROLL_READ_PERMISSIONS, PAYROLL_WRITE_PERMISSIONS, createRunSchema, markPaidSchema, saveRateSchema, updatePayslipSchema } from '@cmsr/shared';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './payroll.controller.js';

const idParams = z.object({ id: z.string().uuid() });
const read = () => requirePermission(...PAYROLL_READ_PERMISSIONS);
const write = () => requirePermission(...PAYROLL_WRITE_PERMISSIONS);
const approve = () => requirePermission(...PAYROLL_APPROVE_PERMISSIONS);

/** /api/v1/payroll (CMSR-75). */
export const payrollRouter: Router = Router();
payrollRouter.get('/runs', read(), controller.listRuns);
payrollRouter.post('/runs', write(), validate({ body: createRunSchema }), controller.createRun);
payrollRouter.get('/runs/:id', read(), validate({ params: idParams }), controller.getRun);
payrollRouter.put('/runs/:id/payslips/:payslipId', write(), validate({ params: idParams.extend({ payslipId: z.string().uuid() }), body: updatePayslipSchema }), controller.updatePayslip);
payrollRouter.post('/runs/:id/approve', approve(), validate({ params: idParams }), controller.approve);
payrollRouter.post('/runs/:id/mark-paid', approve(), validate({ params: idParams, body: markPaidSchema }), controller.markPaid);
payrollRouter.get('/runs/:id/payslips', read(), validate({ params: idParams }), controller.listPayslips);
payrollRouter.get('/runs/:id/payslips.pdf', read(), validate({ params: idParams }), controller.runPayslipsPdf);
payrollRouter.get('/runs/:id/summary.xls', read(), validate({ params: idParams }), controller.summary);
payrollRouter.get('/payslips/:id.pdf', read(), validate({ params: idParams }), controller.payslipPdf);
payrollRouter.get('/rates', read(), controller.listRates);
payrollRouter.put('/rates', write(), validate({ body: saveRateSchema }), controller.saveRate);
