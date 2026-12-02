import { describeVsdcResult } from '@cmsr/shared';

export class AppError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  public constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * AppError for a VSDC result code (CMSR-32, RRA #75). The status, error code and plain-language message
 * come from `describeVsdcResult` in @cmsr/shared, so the POS and back office show the same text; details
 * carry `rraResultCd` / `rraResultMsg` (AGENTS.md §4) plus the suggested action and field.
 */
export function vsdcResultError(resultCd: string | null | undefined, resultMsg?: string | null): AppError {
  const info = describeVsdcResult(resultCd, resultMsg);
  return new AppError(info.httpStatus >= 400 ? info.httpStatus : 502, info.errorCode, info.message, {
    rraResultCd: info.code,
    rraResultMsg: info.vsdcMessage ?? info.rraMessage,
    action: info.action,
    retryable: info.retryable,
    ...(info.field ? { field: info.field } : {}),
  });
}
