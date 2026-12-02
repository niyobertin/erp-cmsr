import type { CodeClassCd } from '@cmsr/shared';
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
export declare function RraCodeSelect({ cls, value, onChange, includeInactive, placeholder, ...rest }: Props): import("react").JSX.Element;
export {};
