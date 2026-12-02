import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { ApiClientError } from '../api-client.js';
export const EMPTY_CLIENT = { customer: null, custTin: '', custName: '', custMobile: '', purchaseCode: '' };
/** The sale body fields of a ClientSection value (customerId + typed overrides). */
export function clientSectionToSale(value) {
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
export function ClientSection({ value, onChange, api, errors = {}, requireMobile = false, disabled = false, }) {
    const [query, setQuery] = useState('');
    const [results, setResults] = useState([]);
    const [check, setCheck] = useState(null);
    const [checking, setChecking] = useState(false);
    const tin = (value.custTin || value.customer?.tin || '').trim();
    useEffect(() => {
        const text = query.trim();
        if (text.length < 2)
            return setResults([]);
        let cancelled = false;
        const timer = setTimeout(async () => {
            try {
                const page = await api.get(`/api/v1/customers?active=true&pageSize=5&q=${encodeURIComponent(text)}`);
                if (!cancelled)
                    setResults(page.data);
            }
            catch {
                if (!cancelled)
                    setResults([]);
            }
        }, 250);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [api, query]);
    const pick = (customer) => {
        setQuery('');
        setResults([]);
        setCheck(null);
        onChange({ ...EMPTY_CLIENT, customer, custMobile: customer?.mobile ?? '' });
    };
    const checkTin = async () => {
        if (!/^\d{9}$/.test(tin))
            return;
        setChecking(true);
        try {
            const taxpayer = await api.get(`/api/v1/rra/taxpayers/${tin}`);
            setCheck({ tin, ok: true, text: `${taxpayer.name} · Active at RRA` });
            if (!value.customer)
                onChange({ ...value, custName: taxpayer.name.slice(0, 60) });
        }
        catch (error) {
            const text = error instanceof ApiClientError && error.code === 'TAXPAYER_DISCARDED'
                ? 'Discarded at RRA: this TIN cannot be used'
                : error instanceof ApiClientError && error.code === 'TAXPAYER_NOT_FOUND'
                    ? 'RRA has no taxpayer with this TIN'
                    : error instanceof Error
                        ? error.message
                        : 'RRA check failed';
            setCheck({ tin, ok: false, text });
        }
        finally {
            setChecking(false);
        }
    };
    return (_jsxs("fieldset", { disabled: disabled, style: styles.fieldset, "aria-label": "Buyer", "data-testid": "client-section", children: [_jsx("legend", { style: styles.legend, children: "Buyer" }), value.customer ? (_jsxs("div", { style: styles.chip, children: [_jsxs("span", { children: [_jsx("strong", { children: value.customer.name }), _jsxs("span", { style: styles.muted, children: [' ', [value.customer.tin && `TIN ${value.customer.tin}`, value.customer.mobile, `No. ${value.customer.custNo}`].filter(Boolean).join(' · ')] })] }), _jsx("button", { type: "button", onClick: () => pick(null), style: styles.link, "aria-label": "Remove customer", children: "Change" })] })) : (_jsxs("label", { style: styles.label, children: ["Customer (optional)", _jsx("input", { "aria-label": "Find customer", placeholder: "TIN, mobile or name", value: query, onChange: (event) => setQuery(event.target.value), style: styles.input }), results.length > 0 && (_jsx("span", { role: "listbox", style: styles.list, children: results.map((customer) => (_jsxs("button", { type: "button", role: "option", "aria-selected": false, onClick: () => pick(customer), style: styles.option, children: [customer.name, _jsxs("span", { style: styles.muted, children: [" ", [customer.tin, customer.mobile].filter(Boolean).join(' · ')] })] }, customer.id))) }))] })), !value.customer?.tin && (_jsx("div", { style: styles.row, children: _jsxs("label", { style: { ...styles.label, flex: 1 }, children: ["Buyer TIN", _jsxs("span", { style: { display: 'flex', gap: 6 }, children: [_jsx("input", { "aria-label": "Buyer TIN", inputMode: "numeric", maxLength: 9, value: value.custTin, onChange: (event) => onChange({ ...value, custTin: event.target.value.replace(/\D/g, '') }), style: { ...styles.input, fontFamily: 'ui-monospace, monospace' } }), _jsx("button", { type: "button", disabled: checking || !/^\d{9}$/.test(tin), onClick: () => void checkTin(), style: styles.button, children: checking ? 'Checking…' : 'Check with RRA' })] }), _jsx(FieldError, { message: errors.custTin }), check && check.tin === tin && (_jsx("span", { role: "status", style: check.ok ? styles.ok : styles.error, children: check.text }))] }) })), tin && !value.customer && (_jsxs("label", { style: styles.label, children: ["Buyer name", _jsx("input", { "aria-label": "Buyer name", maxLength: 60, value: value.custName, onChange: (event) => onChange({ ...value, custName: event.target.value }), style: styles.input }), _jsx(FieldError, { message: errors.custName })] })), tin && (_jsxs("label", { style: styles.label, children: ["Purchase code ", _jsx("span", { style: styles.required, children: "*" }), _jsx("input", { "aria-label": "Purchase code", maxLength: 6, autoComplete: "off", value: value.purchaseCode, onChange: (event) => onChange({ ...value, purchaseCode: event.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 6) }), style: { ...styles.input, fontFamily: 'ui-monospace, monospace', letterSpacing: 2 } }), _jsx("span", { style: styles.muted, children: "Code sent by RRA to the buyer (6 characters)" }), _jsx(FieldError, { message: errors.purchaseCode })] })), _jsxs("label", { style: styles.label, children: ["Buyer mobile ", requireMobile && !tin && _jsx("span", { style: styles.required, children: "*" }), _jsx("input", { "aria-label": "Buyer mobile", inputMode: "tel", maxLength: 10, placeholder: "0788123456", value: value.custMobile, onChange: (event) => onChange({ ...value, custMobile: event.target.value.replace(/\D/g, '') }), style: styles.input }), _jsx(FieldError, { message: errors.custMobile })] })] }));
}
function FieldError({ message }) {
    return message ? (_jsx("span", { role: "alert", style: styles.fieldError, children: message })) : null;
}
const styles = {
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
};
//# sourceMappingURL=ClientSection.js.map