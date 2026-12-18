import { AppError } from './errors.js';

/** The company's TIN for a call to RRA or a fiscal document; a company without one cannot do fiscal work yet. */
export function requireTin(tin: string | null | undefined): string {
  if (!tin) throw new AppError(422, 'TIN_REQUIRED', "Add the company's TIN (Settings > Organisation) before using the VSDC or issuing fiscal documents");
  return tin;
}
