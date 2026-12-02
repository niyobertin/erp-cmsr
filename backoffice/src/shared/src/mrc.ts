/**
 * MRC (Machine Registration Code) validator per CIS spec 3.2.1.
 *
 * Format: BBBCCNNNNNN
 *   BBB  = software developer id (from RRA, 3 uppercase alphanumeric chars)
 *   CC   = developer certificate no. (from RRA, 2 digits)
 *   NNNNNN = ascending serial (from RRA, 6 digits)
 *
 * Regex: ^[A-Z0-9]{3}[0-9]{2}[0-9]{6}$
 * Confirm exact allowed characters with RRA.
 *
 * The VSDC returns mrcNo up to 11 chars, but the validation regex
 * enforces the CIS spec format. If a longer mrcNo is received from
 * the VSDC, it should be truncated or validated against the relaxed
 * format.
 */
import { z } from 'zod';

export const MRC_REGEX = /^[A-Z0-9]{3}[0-9]{2}[0-9]{6}$/;
/** Regex constant with comment: confirm exact rule with RRA */

 /**
  * Validate a Machine Registration Code.
  * Returns true if the MRC matches the expected format.
  */
export function isValidMrc(s: string): boolean {
  return MRC_REGEX.test(s);
}

/**
 * Explain an MRC code by decomposing it into its components.
 *
 * @returns {object} - { developerId: string, certificateNo: string, serial: string }
 *                   or null if the MRC is invalid.
 */
export function explainMrc(s: string): { developerId: string; certificateNo: string; serial: string } | null {
  if (!isValidMrc(s)) return null;

  const developerId = s.slice(0, 3);     // BBB - 3 chars
  const certificateNo = s.slice(3, 5);   // CC - 2 digits
  const serial = s.slice(5);             // NNNNNN - 6 digits

  return { developerId, certificateNo, serial };
}

/**
 * Zod schema for MRC validation (used in API route validation).
 */
export const MRCSchema = z.string().regex(
  /^[A-Z0-9]{3}[0-9]{2}[0-9]{6}$/,
  'Machine Registration Code must match format BBBCCNNNNNN (3 uppercase alphanumeric + 2 digits + 6 digits)'
);

/**
 * Zod schema for optional MRC (allows empty/undefined values).
 */
export const OptionalMRCSchema = z.string().optional().refine((val) => val === undefined || /^[A-Z0-9]{3}[0-9]{2}[0-9]{6}$/.test(val), {
  message: 'Machine Registration Code must match format BBBCCNNNNNN (3 uppercase alphanumeric + 2 digits + 6 digits) if provided',
});