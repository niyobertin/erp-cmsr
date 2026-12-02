import { expect, test } from '@playwright/test';
/** The till's start-up data (GET /api/v1/pos/bootstrap). */
const items = [
    { id: 'i1', name: 'Rice (5 kg)', barcode: '6001001', price: '2400.00', priceL2: '2200.00' },
    { id: 'i2', name: 'Cooking oil (1 L)', barcode: '6001002', price: '4500.00', priceL2: null },
    { id: 'i3', name: 'UHT milk (1 L)', barcode: '6001003', price: '1200.00', priceL2: null },
    { id: 'i4', name: 'Eggs (tray of 30)', barcode: '6001004', price: '3800.00', priceL2: null },
    { id: 'i5', name: 'Sugar (1 kg)', barcode: '6001005', price: '2000.00', priceL2: null },
    { id: 'i6', name: 'Generator', barcode: '6009999', price: '99999999999.99', priceL2: null },
].map((item, index) => ({
    id: item.id,
    itemCd: `RW2NTU000000${index + 1}`,
    name: item.name,
    barcode: item.barcode,
    categoryId: null,
    itemTyCd: 'FINISHED_PRODUCT',
    taxTyCd: 'B',
    defaultPrice: item.price,
    priceL1: null,
    priceL2: item.priceL2,
    priceL3: null,
    priceL4: null,
    priceL5: null,
    availableQty: '100.000',
}));
const bootstrap = {
    generatedAt: '2026-12-01T10:00:00Z',
    company: { tradeName: 'Kigali Mart', tin: '999991130' },
    branch: { id: 'b1', name: 'Head office', bhfId: '00', topMessage: null, bottomMessage: null },
    cashier: { id: 'u1', username: 'aline', fullName: 'Aline' },
    items,
    categories: [],
    paymentMethods: [
        { cd: '01', name: 'CASH' },
        { cd: '06', name: 'MOBILE MONEY' },
    ],
    taxRates: [
        { code: 'A', rate: '0.00' },
        { code: 'B', rate: '18.00' },
    ],
    settings: { receiptWidth: 80, maxLineDiscountPct: 0, requireMobileWithoutTin: false },
    canOverridePrice: false,
};
const me = {
    id: 'u1',
    username: 'aline',
    fullName: 'Aline',
    roleId: 'r1',
    roleName: 'Cashier',
    permissions: ['sales.create'],
    branchIds: ['b1'],
    branches: [{ id: 'b1', name: 'Head office', bhfId: '00' }],
    activeBranchId: 'b1',
    mustChangePassword: false,
};
/** Mocks every API call the back office makes; returns the recorded sale requests. */
async function mockApi(page, options = {}) {
    const sales = [];
    await page.route('**/socket.io/**', (route) => route.abort());
    await page.route('**/api/v1/**', async (route) => {
        const url = new URL(route.request().url());
        const path = url.pathname;
        const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
        if (path === '/api/v1/auth/refresh')
            return json({ accessToken: 'test-token' });
        if (path === '/api/v1/auth/me')
            return json(me);
        if (path === '/api/v1/pos/bootstrap')
            return json(bootstrap);
        if (path === '/api/v1/vsdc/health') {
            return json({ deviceId: 'd1', branchId: 'b1', status: options.vsdc ?? 'OK', lastOkAt: '2026-12-01T10:00:00Z', failures: options.vsdc === 'BLOCKED' ? 3 : 0, since: null, checkedAt: null });
        }
        if (path === '/api/v1/sales/stock-check')
            return json({ ok: true, warehouseId: 'w1', lines: [] });
        if (path === '/api/v1/sales/invoices' && route.request().method() === 'POST') {
            const body = route.request().postDataJSON();
            sales.push({ body, key: route.request().headers()['idempotency-key'] ?? null });
            const total = body.lines.reduce((sum, line) => sum + Number(items.find((item) => item.id === line.itemId).defaultPrice) * Number(line.qty), 0);
            const paid = body.payments.reduce((sum, payment) => sum + Number(payment.amount), 0);
            return json({
                invoice: { id: 'inv-15', label: 'NS', invcNo: 15, signature: { rcptNo: 27, totRcptNo: 32 }, totals: { totAmt: total.toFixed(2) } },
                receiptText: 'RECEIPT NUMBER: 27/32 NS',
                receiptHtml: '<pre>receipt</pre>',
                change: (paid - total).toFixed(2),
            }, 201);
        }
        if (path === '/api/v1/sales/invoices/inv-15/receipt.pdf') {
            return route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'content-disposition': 'attachment; filename="invoice-NS-15.pdf"' }, body: '%PDF-1.3 test' });
        }
        if (path.endsWith('/unread-count'))
            return json({ count: 0 });
        return json({ data: [], page: 1, pageSize: 25, total: 0, counts: {} });
    });
    return sales;
}
/** Opens the till and waits until the catalogue is on screen (scans need it). */
async function openPos(page) {
    await page.goto('/sales/pos');
    await expect(page.getByRole('button', { name: /^Rice \(5 kg\)/ })).toBeVisible();
}
/** A keyboard-wedge scanner: the code typed a few ms apart, then Enter. */
async function scan(page, code) {
    await page.keyboard.type(code, { delay: 5 });
    await page.keyboard.press('Enter');
}
test.describe('POS till (CMSR-49)', () => {
    test('scans 5 items and takes a cash payment in under 30 seconds', async ({ page }) => {
        const sales = await mockApi(page);
        await openPos(page);
        const started = Date.now();
        for (const code of ['6001001', '6001002', '6001003', '6001004', '6001005'])
            await scan(page, code);
        await expect(page.getByTestId('cart-line')).toHaveCount(5);
        await expect(page.getByTestId('total-due')).toHaveText('RWF 13,900.00');
        await page.keyboard.press('F8');
        const payment = page.getByRole('dialog', { name: 'Payment' });
        await payment.getByLabel('Cash tendered').fill('20000');
        await expect(payment.getByTestId('change')).toContainText('6,100.00');
        await page.keyboard.press('Enter');
        await expect(page.getByRole('dialog', { name: 'Sale confirmed' })).toBeVisible();
        const seconds = (Date.now() - started) / 1000;
        test.info().annotations.push({ type: 'duration', description: `${seconds.toFixed(1)} s` });
        expect(seconds).toBeLessThan(30);
        expect(sales).toHaveLength(1);
        expect(sales[0].key).toMatch(/^[0-9a-f-]{36}$/);
        expect(sales[0].body.lines).toHaveLength(5);
        expect(sales[0].body.payments).toEqual([{ methodCd: '01', amount: '20000' }]);
        const success = page.getByRole('dialog', { name: 'Sale confirmed' });
        await expect(success.getByRole('heading', { name: 'Payment successful!' })).toBeVisible();
        await expect(success.getByRole('definition').filter({ hasText: '27/32 NS' })).toBeVisible();
        await expect(success.getByRole('definition').filter({ hasText: 'CASH' })).toBeVisible();
        await expect(success).toContainText('Cash tendered');
        await expect(success).toContainText('RWF 20,000.00');
        const [download] = await Promise.all([page.waitForEvent('download'), success.getByRole('button', { name: /Download invoice/ }).click()]);
        expect(download.suggestedFilename()).toBe('invoice-NS-15.pdf');
        await expect(success.getByRole('button', { name: 'Print receipt' })).toBeVisible();
        await expect(page.getByTestId('receipt-change')).toHaveText('RWF 6,100.00');
        await page.keyboard.press('Enter');
        await expect(page.getByTestId('cart-line')).toHaveCount(0);
    });
    test('displays a very large total in full', async ({ page }) => {
        await mockApi(page);
        await openPos(page);
        await scan(page, '6009999');
        const total = page.getByTestId('total-due');
        await expect(total).toHaveText('RWF 99,999,999,999.99');
        // Fits its box: nothing cut off.
        expect(await total.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
        await page.keyboard.press('F8');
        await expect(page.getByTestId('pay-total')).toHaveText('99,999,999,999.99');
    });
    test('disables Pay while the VSDC is BLOCKED', async ({ page }) => {
        await mockApi(page, { vsdc: 'BLOCKED' });
        await openPos(page);
        await scan(page, '6001001');
        await expect(page.getByTestId('cart-line')).toHaveCount(1);
        await expect(page.getByRole('alert').filter({ hasText: 'VSDC is not answering' })).toBeVisible();
        await expect(page.getByRole('button', { name: /Pay · F8/ })).toBeDisabled();
        await page.keyboard.press('F8');
        await expect(page.getByRole('dialog', { name: 'Payment' })).toHaveCount(0);
    });
    test('re-prices the cart when the price group changes', async ({ page }) => {
        await mockApi(page);
        await openPos(page);
        await scan(page, '6001001');
        await expect(page.getByTestId('line-total')).toHaveText('2,400.00');
        await page.getByLabel('Price group').selectOption('2');
        await expect(page.getByTestId('line-total')).toHaveText('2,200.00');
        await expect(page.getByTestId('total-due')).toHaveText('RWF 2,200.00');
        await expect(page.getByRole('button', { name: /Rice \(5 kg\), 1 in the cart/ })).toHaveAttribute('aria-pressed', 'true');
    });
});
//# sourceMappingURL=pos.e2e.js.map