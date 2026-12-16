/**
 * The RRA badge printed on every invoice and receipt, read from `apps/api/assets/invoice` and cached. A company's
 * own logo comes from `Company.logoUrl`; a company without one prints none.
 */
import { readFile } from 'node:fs/promises';

const DIR = new URL('../../../assets/invoice/', import.meta.url);

type Asset = { png: Buffer; dataUrl: string };

let cache: Promise<{ rra: Asset }> | null = null;

async function load(file: string): Promise<Asset> {
  const png = await readFile(new URL(file, DIR));
  return { png, dataUrl: `data:image/png;base64,${png.toString('base64')}` };
}

/** The RRA badge as a PNG buffer (PDF, printer) and a data URL (HTML). */
export function invoiceAssets(): Promise<{ rra: Asset }> {
  cache ??= load('rra-ebm-logo.png').then((rra) => ({ rra }));
  return cache;
}
