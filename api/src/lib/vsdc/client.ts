/**
 * VSDC Client - Typed VSDC API client
  */
import { describeVsdcResult } from '@cmsr/shared';
import type { VsdcResponse, VsdcResultCd } from '@cmsr/vsdc-types';

// -- Error types --

export class VsdcResultError extends Error {
  constructor(
    public resultCd: string,
    public resultMsg: string,
  ) {
    super(`VSDC error ${resultCd}: ${describeVsdcResult(resultCd, resultMsg).message}`);
  }
}

export class VsdcUnavailableError extends Error {
  constructor(
    public attempts: number,
    lastError?: Error,
  ) {
    super(`VSDC unavailable after ${attempts} ${attempts > 1 ? 'attempts' : 'attempt'}. ${lastError?.message ?? 'No response.'}`);
  }
}

// -- Client options --

export interface VsdcClientOptions {
  baseUrl: string;
  tin: string;
  bhfId: string;
  timeoutMs?: number;
  /** Extra attempts after a network failure or timeout (never after a VSDC answer). */
  retries?: number;
  warnAfterFailures?: number;
  fetchImpl?: typeof fetch;
}

// -- Core client class --

export type VsdcAnswer = { baseUrl: string; tin: string; bhfId: string; endpoint: string; resultCd: string };

export class VsdcClient {
  /** CMSR-33: called with every answer the VSDC gives (any result code). Set once at start-up; must not throw. */
  static onAnswer: ((answer: VsdcAnswer) => void) | null = null;
  opts: VsdcClientOptions & { timeoutMs: number; retries: number };
  constructor(opts: VsdcClientOptions) {
    this.opts = { timeoutMs: 10000, retries: 2, warnAfterFailures: 3, ...opts };
  }

  /** POSTs `{ tin, bhfId, ...body }` to the endpoint and returns the VSDC envelope. */
  async call<T = unknown>(endpoint: string, body: Record<string, unknown>): Promise<VsdcResponse<T>> {
    const url = `${this.opts.baseUrl.replace(/\/+$/, '')}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;
    const payload = JSON.stringify({ tin: this.opts.tin, bhfId: this.opts.bhfId, ...body });
    const doFetch = this.opts.fetchImpl ?? fetch;
    let lastError: Error | undefined;
    const attempts = 1 + Math.max(0, this.opts.retries);
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const response = await doFetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: payload,
          signal: AbortSignal.timeout(this.opts.timeoutMs),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const parsed = (await response.json()) as Partial<VsdcResponse<T>>;
        if (typeof parsed?.resultCd !== 'string') throw new Error('The VSDC answer has no resultCd');
        try {
          VsdcClient.onAnswer?.({ baseUrl: this.opts.baseUrl, tin: this.opts.tin, bhfId: this.opts.bhfId, endpoint, resultCd: parsed.resultCd });
        } catch {
          // the hook is bookkeeping: it must never break a VSDC call
        }
        return {
          resultCd: parsed.resultCd,
          resultMsg: parsed.resultMsg ?? '',
          resultDt: parsed.resultDt ?? '',
          data: (parsed.data ?? null) as T | null,
        };
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
      }
    }
    throw new VsdcUnavailableError(attempts, lastError);
  }
}

// -- Convenience re-exports --

export type { VsdcResultCd };
