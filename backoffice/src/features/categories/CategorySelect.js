import { jsx as _jsx } from "react/jsx-runtime";
import { flattenCategories } from '@cmsr/shared';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { en } from '../../i18n/en.js';
import { useCategories } from './api.js';
/**
 * Category picker (item form, item list filter). Shows the path ("Drinks › Sodas"). `emptyLabel` is
 * the "no category" / "all categories" option. `keepId` keeps an inactive category in the list when
 * an item is already filed in it.
 */
export function CategorySelect({ value, onChange, emptyLabel, keepId, className, invalid, id, 'aria-label': ariaLabel, }) {
    const categories = useCategories(Boolean(keepId));
    const rows = flattenCategories(categories.data ?? []).filter((row) => row.active || row.id === keepId);
    return (_jsx(SearchSelect, { id: id, className: className, "aria-label": ariaLabel ?? en.categories.select, invalid: invalid, value: value, onChange: onChange, disabled: categories.isLoading, options: [{ value: '', label: emptyLabel }, ...rows.map((row) => ({ value: row.id, label: row.label }))] }));
}
//# sourceMappingURL=CategorySelect.js.map