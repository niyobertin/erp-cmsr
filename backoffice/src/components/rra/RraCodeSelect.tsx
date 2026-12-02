import { useMemo } from 'react';
import type { CodeClassCd } from '@cmsr/shared';
import { useRraCodes } from '../../features/rra/api.js';
import { en } from '../../i18n/en.js';
import { SearchSelect } from '../ui/SearchSelect.js';

type Props = {
  /** RRA code class, e.g. CODE_CLASSES.PACKAGING_UNIT. */
  cls: CodeClassCd | string;
  value: string;
  onChange: (cd: string) => void;
  /** Also offer codes RRA turned off (history screens only). */
  includeInactive?: boolean;
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
  placeholder?: string;
  'aria-label'?: string;
  onBlur?: () => void;
};

/**
 * Dropdown for an RRA-coded field (CMSR-25): its options come from GET /api/v1/rra/codes, never from
 * hard-coded lists (AGENTS.md §10). Each option shows the code and its RRA name.
 */
export function RraCodeSelect({ cls, value, onChange, includeInactive = false, placeholder, ...rest }: Props) {
  const codes = useRraCodes(cls, includeInactive);
  const options = useMemo(
    () =>
      (codes.data ?? []).map((code) => ({
        value: code.cd,
        label: `${code.cd} · ${code.name}`,
        description: code.description && code.description !== code.name ? code.description : undefined,
        tag: code.active ? undefined : en.common.inactive,
      })),
    [codes.data],
  );
  const empty = codes.isSuccess && options.length === 0;
  return (
    <SearchSelect
      {...rest}
      value={value}
      onChange={onChange}
      options={options}
      disabled={rest.disabled || codes.isLoading || empty}
      invalid={rest.invalid || codes.isError}
      placeholder={codes.isLoading ? en.rra.codeSelect.loading : empty ? en.rra.codeSelect.empty : (placeholder ?? en.rra.codeSelect.placeholder)}
    />
  );
}
