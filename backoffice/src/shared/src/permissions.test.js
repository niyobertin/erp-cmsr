import { describe, expect, it } from 'vitest';
import { PERMISSION_CODES, PERMISSIONS, SYSTEM_ROLES, hasAnyPermission, permissionArea, } from './permissions.js';
import { createRoleSchema } from './roles.js';
describe('permission codes', () => {
    it('defines the 18 codes from CMSR-23', () => {
        expect(PERMISSION_CODES).toHaveLength(18);
        expect(new Set(PERMISSION_CODES).size).toBe(18);
    });
    it('groups codes by area', () => {
        expect(permissionArea(PERMISSIONS.SALES_DISCOUNT_OVERRIDE)).toBe('sales');
    });
    it('matches any of the required codes', () => {
        expect(hasAnyPermission(['sales.create'], ['sales.refund', 'sales.create'])).toBe(true);
        expect(hasAnyPermission(['sales.create'], ['sales.refund'])).toBe(false);
    });
});
describe('default role matrix', () => {
    const codes = (role) => new Set(SYSTEM_ROLES[role].permissions);
    it('gives Admin every code', () => expect(codes('Admin').size).toBe(18));
    it('keeps Cashier away from refunds, stock and discounts', () => {
        const cashier = codes('Cashier');
        expect(cashier.has('sales.refund')).toBe(false);
        expect(cashier.has('stock.adjust')).toBe(false);
        expect(cashier.has('sales.discount.override')).toBe(false);
        expect(cashier.has('sales.training')).toBe(true);
    });
    it('gives Manager everything except settings, users and accounting', () => {
        const manager = codes('Manager');
        expect(manager.size).toBe(15);
        for (const code of ['settings.manage', 'users.manage', 'accounting.manage'])
            expect(manager.has(code)).toBe(false);
    });
    it('keeps training behind its own code (RRA #42)', () => {
        // Holding sales.create never grants training mode; only sales.training does.
        expect(hasAnyPermission(SYSTEM_ROLES.Cashier.permissions.filter((c) => c !== 'sales.training'), ['sales.training'])).toBe(false);
        expect(codes('StockKeeper').has('sales.training')).toBe(false);
        expect(codes('Accountant').has('sales.training')).toBe(false);
        expect(codes('Auditor').has('sales.training')).toBe(false);
    });
    it('gives Auditor only read codes', () => expect([...codes('Auditor')].sort()).toEqual(['audit.view', 'reports.all']));
});
describe('role schemas', () => {
    it('rejects unknown permission codes and de-duplicates', () => {
        expect(createRoleSchema.safeParse({ name: 'Supervisor', permissions: ['nope'] }).success).toBe(false);
        expect(createRoleSchema.parse({ name: 'Supervisor', permissions: ['sales.copy', 'sales.copy'] }).permissions).toEqual([
            'sales.copy',
        ]);
    });
});
//# sourceMappingURL=permissions.test.js.map