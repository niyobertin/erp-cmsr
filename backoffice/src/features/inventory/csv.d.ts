/** CSV for spreadsheet apps: comma separated, CRLF lines, fields quoted when needed (RFC 4180). */
export declare function toCsv(rows: readonly (readonly (string | number | null | undefined)[])[]): string;
/** Hands the browser a CSV file to save (with a BOM so Excel reads UTF-8). */
export declare function downloadCsv(filename: string, csv: string): void;
