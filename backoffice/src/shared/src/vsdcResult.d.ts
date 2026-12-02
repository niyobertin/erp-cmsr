/**
 * VSDC result codes (CMSR-32, RRA #75): "The CIS shall be able to display and handle errors received
 * from VSDC". Every resultCd from VSDC spec v1.0.5 §4.14 maps to a plain-language message, the action
 * the user (or the outbox) should take, and the HTTP status the API answers with (AGENTS.md §6).
 * The POS and the back office both show `describeVsdcResult(code).message`; an unknown code still shows
 * the raw code and the VSDC's own message.
 */
/** What to do next. NONE = success; CONTACT_SUPPORT = a bug or configuration problem in the CIS itself. */
export declare const VSDC_RESULT_ACTIONS: readonly ["NONE", "RETRY", "FIX_INPUT", "CONTACT_RRA", "CONTACT_SUPPORT"];
export type VsdcResultAction = (typeof VSDC_RESULT_ACTIONS)[number];
/** English labels for the action, shown next to the message (kept here so POS and back office agree). */
export declare const VSDC_RESULT_ACTION_LABELS: Record<VsdcResultAction, string>;
export interface VsdcResultDefinition {
    /** The VSDC's own description (spec §4.14), shown to support staff. */
    rraMessage: string;
    /** Plain-language message for cashiers and managers. */
    message: string;
    action: VsdcResultAction;
    /** Transient: the outbox may send the same request again. */
    retryable: boolean;
    /** Retrying can never succeed: the outbox marks the row DEAD at once (910–912). */
    terminal: boolean;
    /** HTTP status the API answers with when the call was synchronous. */
    httpStatus: number;
    /** SCREAMING_SNAKE error code for `{ error: { code } }`. */
    errorCode: string;
    /** Request field to highlight (FIX_INPUT). */
    field?: 'prcOrdCd' | 'custTin';
}
export declare const VSDC_RESULT_CODES: Readonly<Record<string, VsdcResultDefinition>>;
export interface VsdcResultInfo extends VsdcResultDefinition {
    /** The resultCd as received (trimmed), or '' when none. */
    code: string;
    /** False for a code that is not in spec v1.0.5. */
    known: boolean;
    success: boolean;
    /** The VSDC's resultMsg from the response, when given. */
    vsdcMessage: string | null;
}
/** 000 and 001 are the only success codes; 001 still advances lastReqDt (AGENTS.md §5.9). */
export declare function isVsdcSuccess(code: string | null | undefined): boolean;
/**
 * Describes a resultCd. Unknown codes are not retried (fail closed) and keep the raw code and the
 * VSDC's own message so nothing is hidden from the user.
 */
export declare function describeVsdcResult(code: string | null | undefined, vsdcMessage?: string | null): VsdcResultInfo;
/** One line for a toast or a log: "<message> (RRA code 882)". */
export declare function formatVsdcResult(code: string | null | undefined, vsdcMessage?: string | null): string;
