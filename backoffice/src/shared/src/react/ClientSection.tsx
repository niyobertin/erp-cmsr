import { useEffect, useState, type CSSProperties } from 'react';
import { ApiClientError, type ApiClient } from '../api-client.js';
import type { CustomerDto, CustomerListDto, TaxpayerDto } from '../customers.js';
import type { SaleClientIssue } from '../sales.js';

export type ClientSectionValue = {
  customer: CustomerDto | null;
  custTin: string;
  custName: string;
  custMobile: string;
  purchaseCode: string;
};

export const EMPTY_CLIENT: ClientSectionValue = { customer: null, custTin: '', custName: '', custMobile: '', purchaseCode: '' };

type Field = SaleClientIssue['field'];

/** The sale body fields of a ClientSection value (customerId + typed overrides). */
export function clientSectionToSale(value: ClientSectionValue) {
  return {
    customerId: value.customer?.id,
    custTin: value.custTin || undefined,
    custName: value.custName || undefined,
    custMobile: value.custMobile || undefined,
    purchaseCode: value.purchaseCode || undefined,
  };
}

/**
 * Buyer identification on a sale (CMSR-39), shared by the POS and the back-office invoice form:
 * customer picker (search by TIN, mobile or name), TIN with "Check with RRA", buyer name, purchase
 * code (shown and required when there is a TIN: the 6-character code RRA sent the buyer) and mobile.
 * Errors come from validateSaleClient() or the API (saleClientErrorField maps 881–884 to fields).
 */
export function ClientSection({
  value,
  onChange,
  api,
  errors = {},
  requireMobile = false,
  disabled = false,
}: {
  value: ClientSectionValue;
  onChange: (next: ClientSectionValue) => void;
  api: Pick<ApiClient, 'get'>;
  errors?: Partial<Record<Field, string>>;
  requireMobile?: boolean;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CustomerDto[]>([]);
  const [check, setCheck] = useState<{ tin: string; ok: boolean; text: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const tin = (value.custTin || value.customer?.tin || '').trim();

  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) return setResults([]);
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const page = await api.get<CustomerListDto>(`/api/v1/customers?active=true&pageSize=5&q=${encodeURIComponent(text)}`);
        if (!cancelled) setResults(page.data);
      } catch {
        if (!cancelled) setResults([]);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, query]);

  const pick = (customer: CustomerDto | null) => {
    setQuery('');
    setResults([]);
    setCheck(null);
    onChange({ ...EMPTY_CLIENT, customer, custMobile: customer?.mobile ?? '' });
  };

  const checkTin = async () => {
    if (!/^\d{9}$/.test(tin)) return;
    setChecking(true);
    try {
      const taxpayer = await api.get<TaxpayerDto>(`/api/v1/rra/taxpayers/${tin}`);
      setCheck({ tin, ok: true, text: `${taxpayer.name} · Active at RRA` });
      if (!value.customer) onChange({ ...value, custName: taxpayer.name.slice(0, 60) });
    } catch (error) {
      const text =
        error instanceof ApiClientError && error.code === 'TAXPAYER_DISCARDED'
          ? 'Discarded at RRA: this TIN cannot be used'
          : error instanceof ApiClientError && error.code === 'TAXPAYER_NOT_FOUND'
            ? 'RRA has no taxpayer with this TIN'
            : error instanceof Error
              ? error.message
              : 'RRA check failed';
      setCheck({ tin, ok: false, text });
    } finally {
      setChecking(false);
    }
  };

  return (
    <fieldset disabled={disabled} style={styles.fieldset} aria-label="Buyer" data-testid="client-section">
      <legend style={styles.legend}>Buyer</legend>
      {value.customer ? (
        <div style={styles.chip}>
          <span>
            <strong>{value.customer.name}</strong>
            <span style={styles.muted}>
              {' '}
              {[value.customer.tin && `TIN ${value.customer.tin}`, value.customer.mobile, `No. ${value.customer.custNo}`].filter(Boolean).join(' · ')}
            </span>
          </span>
          <button type="button" onClick={() => pick(null)} style={styles.link} aria-label="Remove customer">
            Change
          </button>
        </div>
      ) : (
        <label style={styles.label}>
          Customer (optional)
          <input
            aria-label="Find customer"
            placeholder="TIN, mobile or name"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            style={styles.input}
          />
          {results.length > 0 && (
            <span role="listbox" style={styles.list}>
              {results.map((customer) => (
                <button key={customer.id} type="button" role="option" aria-selected={false} onClick={() => pick(customer)} style={styles.option}>
                  {customer.name}
                  <span style={styles.muted}> {[customer.tin, customer.mobile].filter(Boolean).join(' · ')}</span>
                </button>
              ))}
            </span>
          )}
        </label>
      )}

      {!value.customer?.tin && (
        <div style={styles.row}>
          <label style={{ ...styles.label, flex: 1 }}>
            Buyer TIN
            <span style={{ display: 'flex', gap: 6 }}>
              <input
                aria-label="Buyer TIN"
                inputMode="numeric"
                maxLength={9}
                value={value.custTin}
                onChange={(event) => onChange({ ...value, custTin: event.target.value.replace(/\D/g, '') })}
                style={{ ...styles.input, fontFamily: 'ui-monospace, monospace' }}
              />
              <button type="button" disabled={checking || !/^\d{9}$/.test(tin)} onClick={() => void checkTin()} style={styles.button}>
                {checking ? 'Checking…' : 'Check with RRA'}
              </button>
            </span>
            <FieldError message={errors.custTin} />
            {check && check.tin === tin && (
              <span role="status" style={check.ok ? styles.ok : styles.error}>
                {check.text}
              </span>
            )}
          </label>
        </div>
      )}
      {tin && !value.customer && (
        <label style={styles.label}>
          Buyer name
          <input aria-label="Buyer name" maxLength={60} value={value.custName} onChange={(event) => onChange({ ...value, custName: event.target.value })} style={styles.input} />
          <FieldError message={errors.custName} />
        </label>
      )}
      {tin && (
        <label style={styles.label}>
          Purchase code <span style={styles.required}>*</span>
          <input
            aria-label="Purchase code"
            maxLength={6}
            autoComplete="off"
            value={value.purchaseCode}
            onChange={(event) => onChange({ ...value, purchaseCode: event.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 6) })}
            style={{ ...styles.input, fontFamily: 'ui-monospace, monospace', letterSpacing: 2 }}
          />
          <span style={styles.muted}>Code sent by RRA to the buyer (6 characters)</span>
          <FieldError message={errors.purchaseCode} />
        </label>
      )}
      <label style={styles.label}>
        Buyer mobile {requireMobile && !tin && <span style={styles.required}>*</span>}
        <input
          aria-label="Buyer mobile"
          inputMode="tel"
          maxLength={10}
          placeholder="0788123456"
          value={value.custMobile}
          onChange={(event) => onChange({ ...value, custMobile: event.target.value.replace(/\D/g, '') })}
          style={styles.input}
        />
        <FieldError message={errors.custMobile} />
      </label>
    </fieldset>
  );
}

function FieldError({ message }: { message?: string }) {
  return message ? (
    <span role="alert" style={styles.fieldError}>
      {message}
    </span>
  ) : null;
}

const styles: Record<string, CSSProperties> = {
  fieldset: { border: '1px solid #e2e8f0', borderRadius: 12, padding: 12, margin: 0, display: 'grid', gap: 10, minWidth: 0 },
  legend: { fontSize: 13, fontWeight: 700, color: '#334155', padding: '0 4px' },
  label: { display: 'grid', gap: 4, fontSize: 13, fontWeight: 600, color: '#1e293b', position: 'relative' },
  row: { display: 'flex', gap: 8 },
  input: { minHeight: 40, borderRadius: 10, border: '1px solid #cbd5e1', padding: '0 10px', fontSize: 15, width: '100%', boxSizing: 'border-box' },
  button: { minHeight: 40, borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', padding: '0 12px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' },
  link: { border: 'none', background: 'none', color: '#1d4ed8', fontWeight: 600, cursor: 'pointer' },
  chip: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, background: '#f1f5f9', borderRadius: 10, padding: '8px 10px', fontSize: 14 },
  list: { position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 20, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, boxShadow: '0 8px 24px rgba(15,23,42,.12)', display: 'grid' },
  option: { textAlign: 'left', border: 'none', background: 'none', padding: '8px 10px', cursor: 'pointer', fontSize: 14 },
  muted: { color: '#64748b', fontSize: 12, fontWeight: 400 },
  required: { color: '#dc2626' },
  ok: { color: '#065f46', background: '#ecfdf5', borderRadius: 8, padding: '4px 8px', fontSize: 13, fontWeight: 500 },
  error: { color: '#b91c1c', background: '#fef2f2', borderRadius: 8, padding: '4px 8px', fontSize: 13, fontWeight: 500 },
  fieldError: { color: '#b91c1c', fontSize: 12, fontWeight: 500 },
} satisfies Record<string, CSSProperties>;
