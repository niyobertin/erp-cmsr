/**
 * Logos printed on the A4 / 80 mm invoice templates (CMSR-61), taken unchanged from the supplied
 * invoice templates (`invoice-templete/`): the company logo and the RRA EBM badge. They are read from
 * `apps/api/assets/invoice` and cached; a company that sets `Company.logoUrl` prints its own logo
 * instead of the bundled one, the RRA badge is always the bundled one.
 */
import { readFile } from 'node:fs/promises';

const DIR = new URL('../../../assets/invoice/', import.meta.url);

type Asset = { png: Buffer; dataUrl: string };

let cache: Promise<{ company: Asset; rra: Asset }> | null = null;

async function load(file: string): Promise<Asset> {
  const png = await readFile(new URL(file, DIR));
  return { png, dataUrl: `data:image/png;base64,${png.toString('base64')}` };
}

/** Company logo and RRA EBM badge as PNG buffers (PDF) and data URLs (HTML). */
export function invoiceAssets(): Promise<{ company: Asset; rra: Asset }> {
  cache ??= Promise.all([load('company-logo.png'), load('rra-ebm-logo.png')]).then(
    ([company, rra]) => ({ company, rra }),
  );
  return cache;
}
