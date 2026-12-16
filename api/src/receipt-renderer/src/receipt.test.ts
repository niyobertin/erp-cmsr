import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { computeLine, computeTotals, type TaxLineInput } from '@cmsr/tax-engine';
import { describe, expect, it } from 'vitest';
import { RendererError, renderLayout, renderText, type ReceiptInput } from './receipt.js';
import type { ReceiptLabel } from './sdc-format.js';

/**
 * Golden files reproduce the CIS spec receipt examples (CISforVSDC technical specs, pages 6–10):
 * NS (13.1), NR (14.1), CR (15.1), TS (16.1), PS (17.1), except that the "not official" warning follows
 * the tax calculation as compliance row #55 and §11 say (the examples draw it above TOTAL). Run with UPDATE_GOLDEN=1 to rewrite them after
 * a reviewed layout change.
 */
const GOLDEN_DIR = fileURLToPath(new URL('../tests/golden/', import.meta.url));
const RATES = { A: '0', B: '18', C: '0', D: '0' };
const ACTIVE_RATES = [
  { code: 'A', name: 'EX', rate: '0' },
  { code: 'B', name: '18%', rate: '18' },
  { code: 'C', name: '', rate: '0' },
  { code: 'D', name: '', rate: '0' },
];
const TAX_LABEL: Record<string, string> = { A: 'A-EX', B: 'B', C: 'C', D: 'D' };
/** Spec dates: 25/5/2012, Kigali time (UTC+2). */
const at = (time: string) => new Date(`2012-05-25T${time}+02:00`);

type ItemSpec = { name: string } & TaxLineInput;

function input(
  label: ReceiptLabel,
  items: ItemSpec[],
  overrides: Partial<ReceiptInput> = {},
): ReceiptInput {
  const results = items.map((item) => computeLine(item, RATES));
  const totals = computeTotals(results, RATES);
  return {
    label,
    company: {
      tradeName: 'Trade Name',
      legalName: 'TAXPAYER NAME LTD',
      address: ['Address, City', '', ''],
      tin: '000000000',
    },
    branch: {
      topMessage: 'Welcome to our shop',
      bottomMessage: 'THANK YOU\nCOME BACK AGAIN\nYOUR BEST STORE IN TOWN',
    },
    client: { tin: '000000000' },
    lines: items.map((item, index) => ({
      name: item.name,
      unitPrice: item.unitPrice,
      qty: item.qty,
      total: results[index]!.totalAmt,
      supplyAmt: results[index]!.supplyAmt,
      discountRate: item.discountRate,
      taxLabel: TAX_LABEL[item.taxTyCd]!,
    })),
    totals,
    activeRates: ACTIVE_RATES,
    payments: [{ label: 'CASH', amount: totals.totAmt }],
    sdc: {
      date: at('11:07:35'),
      sdcId: 'SDC001000001',
      rcptNo: 168,
      totRcptNo: 258,
      internalData: 'TE68SLA234J5EAV3N56988LJQ7',
      signature: 'V249J39CFJ48HE2W',
      qr: '25052012#110735#SDC001000001#168/258 NS#TE68SLA234J5EAV3N56988LJQ7#V249J39CFJ48HE2W',
    },
    cis: { receiptNo: 152, date: at('11:09:32'), mrc: 'AAACC123456', version: 'ERP-CMSR 1.0.0' },
    width: 40,
    ...overrides,
  };
}

const BREAD: ItemSpec = { name: 'Plain Bread', qty: '1', unitPrice: '1000', taxTyCd: 'A' };
const CHEESE: ItemSpec = {
  name: 'Gouda cheese',
  qty: '0.200',
  unitPrice: '33600',
  discountRate: '25',
  taxTyCd: 'B',
};
const GUM: ItemSpec = { name: 'Wriggly gum', qty: '5', unitPrice: '60', taxTyCd: 'B' };
const GRAVEL: ItemSpec = {
  name: 'Gravel /t',
  qty: '5.354',
  unitPrice: '9000',
  discountRate: '25',
  taxTyCd: 'B',
};

const refundSdc = {
  date: at('11:48:27'),
  sdcId: 'SDC001000001',
  rcptNo: 12,
  totRcptNo: 259,
  internalData: 'IR8499TNFCYYCE224HWEV5TAEE',
  signature: '669XTBMMGPE4445D',
  qr: '25052012#114827#SDC001000001#12/259 NR#IR8499TNFCYYCE224HWEV5TAEE#669XTBMMGPE4445D',
};

const CASES: Record<string, ReceiptInput> = {
  ns: input('NS', [BREAD, CHEESE, GUM]),
  nr: input('NR', [GRAVEL], {
    refOriginalSdcReceiptNo: '168/258 NS',
    branch: { topMessage: null, bottomMessage: 'THANK YOU' },
    sdc: refundSdc,
    cis: { receiptNo: 153, date: at('11:50:24'), mrc: 'AAACC123456', version: 'ERP-CMSR 1.0.0' },
  }),
  cr: input('CR', [GRAVEL], {
    refOriginalSdcReceiptNo: '168/258 NS',
    branch: { topMessage: null, bottomMessage: 'THANK YOU\nWE APPRECIATE YOUR BUSINESS' },
    sdc: {
      ...refundSdc,
      date: at('11:49:47'),
      rcptNo: 24,
      totRcptNo: 260,
      signature: 'REE4EGMKDSA2PKMM',
      qr: 'qr-cr',
    },
    cis: { receiptNo: 154, date: at('11:51:44'), mrc: 'AAACC123456', version: 'ERP-CMSR 1.0.0' },
  }),
  ts: input('TS', [BREAD, GUM], {
    sdc: { date: at('11:55:12'), sdcId: 'SDC001000001', rcptNo: 33, totRcptNo: 261 },
    cis: { receiptNo: 155, date: at('11:57:08'), mrc: 'AAACC123456', version: 'ERP-CMSR 1.0.0' },
  }),
  ps: input(
    'PS',
    [
      { name: 'Cement 42.5/50kg', qty: '65', unitPrice: '11000', taxTyCd: 'B' },
      { name: 'Clay local made brick', qty: '5500', unitPrice: '30', taxTyCd: 'B' },
    ],
    {
      branch: {
        topMessage: 'Welcome to our shop',
        bottomMessage: 'THANK YOU\nWE LOOK FORWARD TO EARNING\nYOUR BUSINESS',
      },
      payments: [],
      sdc: { date: at('12:17:41'), sdcId: 'SDC001000001', rcptNo: 25, totRcptNo: 262 },
      cis: { receiptNo: 156, date: at('12:19:38'), mrc: 'AAACC123456', version: 'ERP-CMSR 1.0.0' },
    },
  ),
};

function golden(name: string, text: string) {
  const file = `${GOLDEN_DIR}${name}.txt`;
  if (process.env.UPDATE_GOLDEN) {
    mkdirSync(GOLDEN_DIR, { recursive: true });
    writeFileSync(file, `${text}\n`);
  }
  expect(`${text}\n`).toBe(readFileSync(file, 'utf8'));
}

describe('golden files (CIS spec examples, pages 6–10)', () => {
  for (const [name, receipt] of Object.entries(CASES)) {
    it(`${name.toUpperCase()} at 40 characters`, () => golden(`${name}-40`, renderText(receipt)));
    it(`${name.toUpperCase()} at 48 characters`, () =>
      golden(`${name}-48`, renderText({ ...receipt, width: 48 })));
  }
});

describe('content rules', () => {
  const text = (receipt: ReceiptInput) => renderText(receipt);

  it('NS: totals of the spec example and the SDC block with dashed internal data and signature', () => {
    const ns = text(CASES.ns!);
    for (const fragment of [
      'TOTAL                            6340.00',
      'TOTAL A-EX                       1000.00',
      'TOTAL B-18.00%                   5340.00',
      'TOTAL TAX B                       814.58',
      'TOTAL TAX                         814.58',
      'ITEMS NUMBER                           3',
      'RECEIPT NUMBER:               168/258 NS',
      'TE68-SLA2-34J5-EAV3-N569-88LJ-Q7',
      'V249-J39C-FJ48-HE2W',
      'discount -25%                    5040.00',
      '[QR]',
    ]) {
      expect(ns).toContain(fragment);
    }
    expect(ns).not.toContain(NOT_OFFICIAL_TEXT);
    expect(ns.split('\n').every((line) => line.length <= 40)).toBe(true);
  });

  it('NR: every amount negative, REF. NORMAL RECEIPT#, quantities stay positive', () => {
    const nr = text(CASES.nr!);
    expect(nr).toContain('REF. NORMAL RECEIPT#:');
    expect(nr).toContain('168/258 NS');
    expect(nr).toMatch(/9000\.00x\s+5\.354\s+-48186\.00B/);
    expect(nr).toContain('discount -25%                  -36139.50');
    expect(nr).toContain('TOTAL TAX B                     -5512.81');
    expect(nr).toContain('CASH                           -36139.50');
    expect(nr).not.toContain('TOTAL A-EX');
  });

  it('copies, training and proforma: title twice, NOT OFFICIAL text, no signature for T/P', () => {
    const cr = text(CASES.cr!);
    expect(cr.match(/^ +COPY$/gm)).toHaveLength(2);
    expect(cr).toContain(NOT_OFFICIAL_TEXT);
    expect(cr).toContain('REE4-EGMK-DSA2-PKMM');
    expect(cr).toContain('SDC INFORMATION');
    for (const [receipt, title] of [
      [CASES.ts!, 'TRAINING MODE'],
      [CASES.ps!, 'PROFORMA'],
    ] as const) {
      const out = text(receipt);
      expect(out.split('\n').filter((line) => line.trim() === title)).toHaveLength(2);
      expect(out).toContain(NOT_OFFICIAL_TEXT);
      expect(out).not.toContain('Internal Data');
      expect(out).not.toContain('Receipt Signature');
      expect(out).not.toContain('[QR]');
    }
    expect(text(CASES.ps!)).not.toContain('ITEMS NUMBER');
    expect(text(CASES.ps!)).not.toContain('CASH');
  });

  it('prints 0 % labels only when used and the rate > 0 label always', () => {
    const onlyA = input('NS', [BREAD]);
    const out = text(onlyA);
    expect(out).toContain('TOTAL A-EX');
    expect(out).toContain('TOTAL B-18.00%                      0.00');
    expect(out).not.toContain('TOTAL C');
    expect(out).not.toContain('TOTAL D');
    const withD = text(input('NS', [{ name: 'Water', qty: 1, unitPrice: 500, taxTyCd: 'D' }]));
    expect(withD).toContain('TOTAL D                           500.00');
  });

  it('prints the client TIN, name and mobile (RRA #37)', () => {
    const out = text(
      input('NS', [GUM], {
        client: { tin: '100600570', name: 'SAMPLE TAXPAYER LTD', mobile: '0788123456' },
      }),
    );
    expect(out).toContain('Client ID: 100600570');
    expect(out).toContain('Client: SAMPLE TAXPAYER LTD');
    expect(out).toContain('Mobile: 0788123456');
  });

  it('displays very large totals without overflow (99,999,999,999.99)', () => {
    const big = input('NS', [{ name: 'Big', qty: 1, unitPrice: '99999999999.99', taxTyCd: 'B' }]);
    const out = text(big);
    expect(out).toContain('99999999999.99');
    expect(out.split('\n').every((line) => line.length <= 40)).toBe(true);
  });

  it('wraps long names and messages inside the width', () => {
    const out = text(
      input(
        'NS',
        [{ ...GUM, name: 'A very long item name that cannot fit on one roll line at all' }],
        { width: 40 },
      ),
    );
    expect(out.split('\n').every((line) => line.length <= 40)).toBe(true);
    expect(out).toContain('A very long item name that cannot fit');
  });

  it('marks titles and the warning for double size in the layout (PDF ≥ 2×)', () => {
    const blocks = renderLayout(CASES.ts!);
    expect(
      blocks
        .filter((block) => block.type === 'center' && block.emphasis === 'double')
        .map((block) => (block.type === 'center' ? block.text : '')),
    ).toEqual(['TRAINING MODE', NOT_OFFICIAL_TEXT, 'TRAINING MODE']);
    expect(blocks[0]).toEqual({ type: 'logo' });
  });
});

const NOT_OFFICIAL_TEXT = 'THIS IS NOT AN OFFICIAL RECEIPT';

describe('position of the warning (RRA #55, CIS §11)', () => {
  it('comes after the tax calculation on every label that carries it, on both roll widths', () => {
    for (const receipt of Object.values(CASES)) {
      for (const width of [40, 48] as const) {
        const out = renderText({ ...receipt, width });
        if (!out.includes(NOT_OFFICIAL_TEXT)) continue;
        expect(out.indexOf(NOT_OFFICIAL_TEXT), `${receipt.label} ${width}`).toBeGreaterThan(out.indexOf('TOTAL TAX '));
      }
    }
  });
});

describe('missing mandatory fields', () => {
  it('lists every missing field and never renders', () => {
    const broken = {
      ...CASES.ns!,
      company: {
        ...CASES.ns!.company,
        tin: '12',
        address: ['', '', ''] as [string, string, string],
      },
      sdc: { ...CASES.ns!.sdc!, signature: '', qr: null },
      cis: { ...CASES.ns!.cis, mrc: '' },
    };
    try {
      renderText(broken);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(RendererError);
      expect((error as RendererError).missing).toEqual([
        'company.tin',
        'company.address',
        'sdc.signature',
        'sdc.qr',
        'cis.mrc',
      ]);
    }
  });

  it('requires the original receipt number on refunds and payments except on proforma', () => {
    expect(() => renderText({ ...CASES.nr!, refOriginalSdcReceiptNo: null })).toThrow(
      /refOriginalSdcReceiptNo/,
    );
    expect(() => renderText({ ...CASES.ns!, payments: [] })).toThrow(/payments/);
    expect(() => renderText({ ...CASES.ns!, sdc: undefined })).toThrow(/sdc/);
    expect(() => renderText({ ...CASES.ns!, width: 32 as 40 })).toThrow(/width/);
    expect(() => renderText({ ...CASES.ns!, lines: [] })).toThrow(/lines/);
  });
});

describe('separators', () => {
  it('never prints two separator lines in a row (walk-in sale without top message)', () => {
    const plain = renderText(
      input('NS', [GUM], { client: {}, branch: { topMessage: null, bottomMessage: 'THANK YOU' } }),
    );
    const lines = plain.split('\n');
    expect(
      lines.some((line, index) => /^-+$/.test(line) && /^-+$/.test(lines[index - 1] ?? '')),
    ).toBe(false);
  });
});
