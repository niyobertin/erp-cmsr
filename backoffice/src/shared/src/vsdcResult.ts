/**
 * VSDC result codes (CMSR-32, RRA #75): "The CIS shall be able to display and handle errors received
 * from VSDC". Every resultCd from VSDC spec v1.0.5 §4.14 maps to a plain-language message, the action
 * the user (or the outbox) should take, and the HTTP status the API answers with (AGENTS.md §6).
 * The POS and the back office both show `describeVsdcResult(code).message`; an unknown code still shows
 * the raw code and the VSDC's own message.
 */

/** What to do next. NONE = success; CONTACT_SUPPORT = a bug or configuration problem in the CIS itself. */
export const VSDC_RESULT_ACTIONS = ['NONE', 'RETRY', 'FIX_INPUT', 'CONTACT_RRA', 'CONTACT_SUPPORT'] as const;
export type VsdcResultAction = (typeof VSDC_RESULT_ACTIONS)[number];

/** English labels for the action, shown next to the message (kept here so POS and back office agree). */
export const VSDC_RESULT_ACTION_LABELS: Record<VsdcResultAction, string> = {
  NONE: 'No action needed',
  RETRY: 'Try again in a moment. Queued documents are retried automatically.',
  FIX_INPUT: 'Correct the highlighted information and try again.',
  CONTACT_RRA: 'Contact RRA (VSDC support) with the code shown.',
  CONTACT_SUPPORT: 'Contact your system administrator with the code shown.',
};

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

const ok = (rraMessage: string, message: string, errorCode: string): VsdcResultDefinition => ({
  rraMessage,
  message,
  action: 'NONE',
  retryable: false,
  terminal: false,
  httpStatus: 200,
  errorCode,
});

const clientError = (rraMessage: string, retryable: boolean): VsdcResultDefinition => ({
  rraMessage,
  message: retryable
    ? 'The CIS could not reach the VSDC properly. It will try again.'
    : 'The CIS could not build a valid request for the VSDC.',
  action: retryable ? 'RETRY' : 'CONTACT_SUPPORT',
  retryable,
  terminal: false,
  httpStatus: 502,
  errorCode: 'VSDC_CLIENT_ERROR',
});

export const VSDC_RESULT_CODES: Readonly<Record<string, VsdcResultDefinition>> = {
  '000': ok('It is succeeded', 'Accepted by the VSDC.', 'VSDC_OK'),
  '001': ok('There is no search result', 'Accepted by the VSDC. There was nothing new to download.', 'VSDC_NO_RESULT'),

  '881': {
    rraMessage: 'Purchase is mandatory',
    message: "This buyer has a TIN, so their purchase code is required. Ask the buyer for the purchase code from their RRA account.",
    action: 'FIX_INPUT',
    retryable: false,
    terminal: false,
    httpStatus: 422,
    errorCode: 'PURCHASE_CODE_REQUIRED',
    field: 'prcOrdCd',
  },
  '882': {
    rraMessage: 'Purchase code is invalid',
    message: 'The purchase code is not valid for this buyer. Check the code with the buyer and enter it again.',
    action: 'FIX_INPUT',
    retryable: false,
    terminal: false,
    httpStatus: 422,
    errorCode: 'PURCHASE_CODE_INVALID',
    field: 'prcOrdCd',
  },
  '883': {
    rraMessage: 'Purchase already used',
    message: 'This purchase code has already been used. Ask the buyer to generate a new purchase code.',
    action: 'FIX_INPUT',
    retryable: false,
    terminal: false,
    httpStatus: 422,
    errorCode: 'PURCHASE_CODE_USED',
    field: 'prcOrdCd',
  },
  '884': {
    rraMessage: 'Invalid customer TIN was provided',
    message: "The buyer's TIN is not valid. Check the 9-digit TIN and enter it again.",
    action: 'FIX_INPUT',
    retryable: false,
    terminal: false,
    httpStatus: 422,
    errorCode: 'CUSTOMER_TIN_INVALID',
    field: 'custTin',
  },

  '891': clientError('An error occurred while Request URL is created.', false),
  '892': clientError('An error occurred while Request Header data is created.', false),
  '893': clientError('An error occurred while Request Body data is created.', false),
  '894': clientError('An error regarding server communication occurred.', true),
  '895': clientError('An error regarding unallowed Request Method occurred.', false),
  '896': clientError('An error regarding Request Status occurred.', true),
  // 897 and 898 are reserved in the client range but not described in spec v1.0.5.
  '897': clientError('Client-side request error (not described in spec v1.0.5).', true),
  '898': clientError('Client-side request error (not described in spec v1.0.5).', true),
  '899': clientError('An error regarding Client occurred.', true),

  '900': {
    rraMessage: 'There is no Header information',
    message: 'The VSDC rejected the request because its header was missing. The CIS configuration needs checking.',
    action: 'CONTACT_SUPPORT',
    retryable: false,
    terminal: false,
    httpStatus: 502,
    errorCode: 'VSDC_NO_HEADER',
  },
  '901': {
    rraMessage: 'It is not valid device',
    message: 'This device serial is not registered with RRA for this TIN and branch. Check the serial number, or ask RRA to approve the device.',
    action: 'CONTACT_RRA',
    retryable: false,
    terminal: false,
    httpStatus: 422,
    errorCode: 'DEVICE_NOT_VALID',
  },
  '902': {
    rraMessage: 'This device is installed',
    message: 'This device is already installed. Use the existing installation, or ask RRA to reset it.',
    action: 'CONTACT_RRA',
    retryable: false,
    terminal: false,
    httpStatus: 409,
    errorCode: 'DEVICE_ALREADY_INSTALLED',
  },
  '903': {
    rraMessage: 'Only VSDC device can be verified.',
    message: 'Only a VSDC device can be initialized on this server. Check the VSDC address and device type.',
    action: 'CONTACT_RRA',
    retryable: false,
    terminal: false,
    httpStatus: 422,
    errorCode: 'ONLY_VSDC_DEVICE',
  },

  '910': {
    rraMessage: 'Request parameter error',
    message: 'The VSDC rejected a request parameter. This is a CIS error and will not be retried.',
    action: 'CONTACT_SUPPORT',
    retryable: false,
    terminal: true,
    httpStatus: 502,
    errorCode: 'VSDC_REQUEST_PARAMETER_ERROR',
  },
  '911': {
    rraMessage: 'There is no request full text',
    message: 'The VSDC received an empty request. This is a CIS error and will not be retried.',
    action: 'CONTACT_SUPPORT',
    retryable: false,
    terminal: true,
    httpStatus: 502,
    errorCode: 'VSDC_REQUEST_BODY_ERROR',
  },
  '912': {
    rraMessage: 'There is a request Method error.',
    message: 'The VSDC rejected the request method. This is a CIS error and will not be retried.',
    action: 'CONTACT_SUPPORT',
    retryable: false,
    terminal: true,
    httpStatus: 502,
    errorCode: 'VSDC_REQUEST_METHOD_ERROR',
  },

  '921': {
    rraMessage: 'Sales or sales invoice data which is declared cannot be received.',
    message: 'The VSDC cannot accept this sale because the period has already been declared. A manager must review it.',
    action: 'CONTACT_RRA',
    retryable: false,
    terminal: false,
    httpStatus: 422,
    errorCode: 'VSDC_SALES_DECLARED',
  },
  '922': {
    rraMessage: 'Sales invoice data can be received after receiving the sales data.',
    message: 'The VSDC needs the sale itself before this invoice. A manager must review the order of the documents.',
    action: 'CONTACT_RRA',
    retryable: false,
    terminal: false,
    httpStatus: 422,
    errorCode: 'VSDC_SALES_ORDER',
  },

  '990': {
    rraMessage: 'The maxium number of views are exceeded',
    message: 'The VSDC request limit was reached. Try again later.',
    action: 'RETRY',
    retryable: true,
    terminal: false,
    httpStatus: 422,
    errorCode: 'VSDC_LIMIT_EXCEEDED',
  },
  '991': {
    rraMessage: 'There is an error during registration',
    message: 'The VSDC could not save this record. Check the data, then contact RRA if it happens again.',
    action: 'CONTACT_RRA',
    retryable: false,
    terminal: false,
    httpStatus: 422,
    errorCode: 'VSDC_REGISTRATION_ERROR',
  },
  '992': {
    rraMessage: 'There is an error during modification',
    message: 'The VSDC could not update this record. Check the data, then contact RRA if it happens again.',
    action: 'CONTACT_RRA',
    retryable: false,
    terminal: false,
    httpStatus: 422,
    errorCode: 'VSDC_MODIFICATION_ERROR',
  },
  '993': {
    rraMessage: 'There is an error during deletion',
    message: 'The VSDC could not delete this record. Contact RRA if it happens again.',
    action: 'CONTACT_RRA',
    retryable: false,
    terminal: false,
    httpStatus: 422,
    errorCode: 'VSDC_DELETION_ERROR',
  },
  '994': {
    rraMessage: 'There is an overlapped Data',
    message: 'The VSDC already has this record (duplicate).',
    action: 'FIX_INPUT',
    retryable: false,
    terminal: false,
    httpStatus: 409,
    errorCode: 'VSDC_DUPLICATE',
  },
  '995': {
    rraMessage: 'There is no downloaded file',
    message: 'The VSDC has no file to download. Contact RRA if it happens again.',
    action: 'CONTACT_RRA',
    retryable: false,
    terminal: false,
    httpStatus: 422,
    errorCode: 'VSDC_NO_FILE',
  },
  // 996–998 are reserved in the server range but not described in spec v1.0.5.
  '996': {
    rraMessage: 'Server error (not described in spec v1.0.5).',
    message: 'The VSDC reported an error. Contact RRA with the code shown.',
    action: 'CONTACT_RRA',
    retryable: false,
    terminal: false,
    httpStatus: 422,
    errorCode: 'VSDC_SERVER_ERROR',
  },
  '997': {
    rraMessage: 'Server error (not described in spec v1.0.5).',
    message: 'The VSDC reported an error. Contact RRA with the code shown.',
    action: 'CONTACT_RRA',
    retryable: false,
    terminal: false,
    httpStatus: 422,
    errorCode: 'VSDC_SERVER_ERROR',
  },
  '998': {
    rraMessage: 'Server error (not described in spec v1.0.5).',
    message: 'The VSDC reported an error. Contact RRA with the code shown.',
    action: 'CONTACT_RRA',
    retryable: false,
    terminal: false,
    httpStatus: 422,
    errorCode: 'VSDC_SERVER_ERROR',
  },
  '999': {
    rraMessage: 'There is an unknown error. Please ask it administrator',
    message: 'The VSDC had an unexpected error. The CIS will try again; contact RRA if it continues.',
    action: 'RETRY',
    retryable: true,
    terminal: false,
    httpStatus: 502,
    errorCode: 'VSDC_UNKNOWN_ERROR',
  },
};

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
export function isVsdcSuccess(code: string | null | undefined): boolean {
  return code === '000' || code === '001';
}

/**
 * Describes a resultCd. Unknown codes are not retried (fail closed) and keep the raw code and the
 * VSDC's own message so nothing is hidden from the user.
 */
export function describeVsdcResult(code: string | null | undefined, vsdcMessage?: string | null): VsdcResultInfo {
  const normalized = (code ?? '').trim();
  const definition = VSDC_RESULT_CODES[normalized];
  const message = vsdcMessage?.trim() ? vsdcMessage.trim() : null;
  if (definition) return { ...definition, code: normalized, known: true, success: isVsdcSuccess(normalized), vsdcMessage: message };
  return {
    code: normalized,
    known: false,
    success: false,
    vsdcMessage: message,
    rraMessage: message ?? 'Unknown result code',
    message: `The VSDC answered with an unknown result code${normalized ? ` ${normalized}` : ''}${message ? `: ${message}` : ''}.`,
    action: 'CONTACT_RRA',
    retryable: false,
    terminal: false,
    httpStatus: 502,
    errorCode: 'VSDC_UNKNOWN_RESULT',
  };
}

/** One line for a toast or a log: "<message> (RRA code 882)". */
export function formatVsdcResult(code: string | null | undefined, vsdcMessage?: string | null): string {
  const info = describeVsdcResult(code, vsdcMessage);
  return info.code ? `${info.message} (RRA code ${info.code})` : info.message;
}
