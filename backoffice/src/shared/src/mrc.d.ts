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
export declare const MRC_REGEX: RegExp;
/** Regex constant with comment: confirm exact rule with RRA */
/**
 * Validate a Machine Registration Code.
 * Returns true if the MRC matches the expected format.
 */
export declare function isValidMrc(s: string): boolean;
/**
 * Explain an MRC code by decomposing it into its components.
 *
 * @returns {object} - { developerId: string, certificateNo: string, serial: string }
 *                   or null if the MRC is invalid.
 */
export declare function explainMrc(s: string): {
    developerId: string;
    certificateNo: string;
    serial: string;
} | null;
/**
 * Zod schema for MRC validation (used in API route validation).
 */
export declare const MRCSchema: z.ZodString;
/**
 * Zod schema for optional MRC (allows empty/undefined values).
 */
export declare const OptionalMRCSchema: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
