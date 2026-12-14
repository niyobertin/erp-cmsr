import { z } from 'zod';
import { tinSchema } from './organisation.js';

/** The exact text an Admin must type to confirm a TIN reset (CMSR-21, CIS 7.2 / 7.3). */
export const tinResetConfirmText = (currentTin: string): string => `RESET ${currentTin}`;

export const tinResetSchema = z.object({
  newTin: tinSchema,
  confirmText: z.string().min(1, 'Type the confirmation text'),
});
export type TinResetInput = z.output<typeof tinResetSchema>;

export type ServiceModeStatusDto = {
  /** SERVICE_MODE_ENABLED on the server. The reset is refused (403) when false. */
  enabled: boolean;
  currentTin: string | null;
  /** The text the Admin must type, e.g. "RESET 999991130". */
  confirmText: string | null;
};

export type TinResetResultDto = {
  previousTin: string;
  newTin: string;
  /** File name of the encrypted backup taken before the wipe (the audit row records the full path). */
  backupFile: string;
  wipedTables: number;
};
