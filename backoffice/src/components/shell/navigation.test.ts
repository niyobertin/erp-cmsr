import { describe, expect, it } from 'vitest';
import { PERMISSIONS } from '@cmsr/shared';
import { en } from '../../i18n/en.js';
import { NAVIGATION, destinations, visibleNavigation } from './navigation.js';

const pages = (codes: string[]) =>
  destinations(visibleNavigation(NAVIGATION, new Set(codes))).map((page) => page.to);

describe('RRA settings pages (CMSR-25 / CMSR-31)', () => {
  it('shows RRA data and the sync queue (with its badge) to settings managers', () => {
    expect(pages([PERMISSIONS.SETTINGS_MANAGE])).toEqual(
      expect.arrayContaining(['/settings/rra-data', '/settings/rra-sync-queue']),
    );
    const settings = NAVIGATION.find((item) => item.label === en.nav.settings);
    expect(
      settings?.children?.find((child) => child.to === '/settings/rra-sync-queue')?.badge,
    ).toBe('outbox');
  });

  it('shows only the sync queue to reports.all and nothing to cashiers', () => {
    const reports = pages([PERMISSIONS.REPORTS_ALL]);
    expect(reports).toContain('/settings/rra-sync-queue');
    expect(reports).not.toContain('/settings/rra-data');
    expect(pages([PERMISSIONS.SALES_CREATE])).not.toContain('/settings/rra-sync-queue');
  });
});

describe('RRA notices (CMSR-27)', () => {
  it('shows the notices inbox with its unread badge to every role', () => {
    expect(pages([PERMISSIONS.SALES_CREATE])).toContain('/notices');
    expect(pages([])).toContain('/notices');
    expect(NAVIGATION.find((item) => item.to === '/notices')?.badge).toBe('notices');
  });
});

describe('Catalogue > Items (CMSR-34)', () => {
  it('shows the items page to everyone who reads the catalogue, not to users without those codes', () => {
    expect(pages([PERMISSIONS.ITEMS_MANAGE])).toContain('/catalogue/items');
    expect(pages([PERMISSIONS.SALES_CREATE])).toContain('/catalogue/items');
    expect(pages([PERMISSIONS.AUDIT_VIEW])).toContain('/catalogue/items');
    expect(pages([PERMISSIONS.USERS_MANAGE])).not.toContain('/catalogue/items');
  });
});

describe('Inventory (CMSR-43 / CMSR-44)', () => {
  const inventory = [
    '/inventory/balances',
    '/inventory/movements',
    '/inventory/adjustments',
    '/inventory/processing',
  ];
  it('shows the stock pages to stock keepers and the Auditor, not to cashiers', () => {
    expect(pages([PERMISSIONS.STOCK_ADJUST])).toEqual(expect.arrayContaining(inventory));
    expect(pages([PERMISSIONS.AUDIT_VIEW])).toEqual(expect.arrayContaining(inventory));
    expect(pages([PERMISSIONS.SALES_CREATE]).filter((to) => to.startsWith('/inventory'))).toEqual(
      [],
    );
  });
});

describe('Customers (CMSR-38)', () => {
  it('shows customers to sellers, managers, reports and the Auditor, not to stock keepers', () => {
    expect(pages([PERMISSIONS.SALES_CREATE])).toContain('/customers');
    expect(pages([PERMISSIONS.SETTINGS_MANAGE])).toContain('/customers');
    expect(pages([PERMISSIONS.AUDIT_VIEW])).toContain('/customers');
    expect(pages([PERMISSIONS.STOCK_ADJUST])).not.toContain('/customers');
  });
});

describe('Purchases > Suppliers (CMSR-41)', () => {
  it('shows suppliers to buyers, reports and the Auditor, not to cashiers', () => {
    expect(pages([PERMISSIONS.PURCHASES_MANAGE])).toContain('/purchases/suppliers');
    expect(pages([PERMISSIONS.AUDIT_VIEW])).toContain('/purchases/suppliers');
    expect(pages([PERMISSIONS.SALES_CREATE])).not.toContain('/purchases/suppliers');
  });
});

describe('Reports > Electronic journal (CMSR-81)', () => {
  it('shows the journal to the Auditor (audit.view) only', () => {
    expect(pages([PERMISSIONS.AUDIT_VIEW])).toContain('/reports/journal');
    expect(pages([PERMISSIONS.SALES_CREATE, PERMISSIONS.REPORTS_XZ])).not.toContain(
      '/reports/journal',
    );
  });
});

describe('Reports > Stock valuation and Margin (CMSR-48)', () => {
  it('shows the costing reports to report readers and the Auditor, not to cashiers', () => {
    for (const permission of [PERMISSIONS.REPORTS_ALL, PERMISSIONS.AUDIT_VIEW]) {
      expect(pages([permission])).toEqual(expect.arrayContaining(['/reports/stock-valuation', '/reports/margin']));
    }
    expect(pages([PERMISSIONS.SALES_CREATE, PERMISSIONS.REPORTS_XZ])).not.toContain('/reports/margin');
  });
});

describe('Sales (CMSR-50 / CMSR-49)', () => {
  it('shows POS, Invoices and Proformas to the permitted sales and audit roles', () => {
    expect(pages([PERMISSIONS.SALES_CREATE])).toEqual(
      expect.arrayContaining(['/sales/pos', '/sales/invoices']),
    );
    expect(pages([PERMISSIONS.SALES_CREATE])).toContain('/sales/proformas');
    expect(pages([PERMISSIONS.AUDIT_VIEW])).toContain('/sales/invoices');
    expect(pages([PERMISSIONS.AUDIT_VIEW])).toContain('/sales/proformas');
    expect(pages([PERMISSIONS.AUDIT_VIEW])).not.toContain('/sales/pos');
  });
});

describe('Service mode page (CMSR-21)', () => {
  const visible = (on: boolean) =>
    destinations(visibleNavigation(NAVIGATION, new Set([PERMISSIONS.SETTINGS_MANAGE]), on)).map((page) => page.to);
  it('is hidden unless service mode is on', () => {
    expect(visible(false)).not.toContain('/settings/service-mode');
    expect(visible(true)).toContain('/settings/service-mode');
  });
});
