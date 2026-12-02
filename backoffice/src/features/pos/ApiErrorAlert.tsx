import { ApiClientError, describeShortages } from '@cmsr/shared';

/** An API error as the cashier should read it (message, RRA code, stock shortages). */
export function ApiErrorAlert({ error }: { error: unknown }) {
  if (!error) return null;
  const api = error instanceof ApiClientError ? error : null;
  const details = (api?.details ?? {}) as { rraResultCd?: string };
  const shortages = api?.code === 'INSUFFICIENT_STOCK' ? describeShortages(api.details) : [];
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
      {error instanceof Error ? error.message : 'Something went wrong'}
      {details.rraResultCd && <span className="block font-normal">RRA code {details.rraResultCd}</span>}
      {shortages.map((line) => (
        <span key={line} className="block font-normal">
          {line}
        </span>
      ))}
    </div>
  );
}
