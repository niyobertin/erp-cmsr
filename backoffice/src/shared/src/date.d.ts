export declare function toVsdcDateTime(date?: Date): string;
export declare function toVsdcDate(date?: Date): string;
/** Calendar parts of a moment in the business time zone (Africa/Kigali). month is 1–12. */
export declare function kigaliDateParts(date?: Date): {
    year: number;
    month: number;
    day: number;
    hour: number;
};
/** Start of a Kigali calendar day (yyyy-MM-dd) as a UTC instant. */
export declare function kigaliDayStart(isoDate: string): Date;
/** Kigali calendar day (yyyy-MM-dd) of an instant. */
export declare function toKigaliIsoDate(date?: Date): string;
/** First and last Kigali calendar day (yyyy-MM-dd) of the month containing `date`. */
export declare function kigaliMonthRange(date?: Date): {
    from: string;
    to: string;
};
/** Adds whole days to a yyyy-MM-dd date. */
export declare function addDaysIso(isoDate: string, days: number): string;
/**
 * Parses a VSDC date-time (yyyyMMddHHmmss, Africa/Kigali) into a UTC instant; null when malformed
 * (wrong length, or a calendar value that does not exist such as 20260231…).
 */
export declare function fromVsdcDateTime(value: string | null | undefined): Date | null;
