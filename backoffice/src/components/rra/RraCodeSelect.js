import { jsx as _jsx } from "react/jsx-runtime";
import { useMemo } from 'react';
import { useRraCodes } from '../../features/rra/api.js';
import { en } from '../../i18n/en.js';
import { SearchSelect } from '../ui/SearchSelect.js';
/**
 * Dropdown for an RRA-coded field (CMSR-25): its options come from GET /api/v1/rra/codes, never from
 * hard-coded lists (AGENTS.md §10). Each option shows the code and its RRA name.
 */
export function RraCodeSelect({ cls, value, onChange, includeInactive = false, placeholder, ...rest }) {
    const codes = useRraCodes(cls, includeInactive);
    const options = useMemo(() => (codes.data ?? []).map((code) => ({
        value: code.cd,
        label: `${code.cd} · ${code.name}`,
        description: code.description && code.description !== code.name ? code.description : undefined,
        tag: code.active ? undefined : en.common.inactive,
    })), [codes.data]);
    const empty = codes.isSuccess && options.length === 0;
    return (_jsx(SearchSelect, { ...rest, value: value, onChange: onChange, options: options, disabled: rest.disabled || codes.isLoading || empty, invalid: rest.invalid || codes.isError, placeholder: codes.isLoading ? en.rra.codeSelect.loading : empty ? en.rra.codeSelect.empty : (placeholder ?? en.rra.codeSelect.placeholder) }));
}
//# sourceMappingURL=RraCodeSelect.js.map