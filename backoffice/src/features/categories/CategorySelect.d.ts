/**
 * Category picker (item form, item list filter). Shows the path ("Drinks › Sodas"). `emptyLabel` is
 * the "no category" / "all categories" option. `keepId` keeps an inactive category in the list when
 * an item is already filed in it.
 */
export declare function CategorySelect({ value, onChange, emptyLabel, keepId, className, invalid, id, 'aria-label': ariaLabel, }: {
    value: string;
    onChange: (value: string) => void;
    emptyLabel: string;
    keepId?: string | null;
    className?: string;
    invalid?: boolean;
    id?: string;
    'aria-label'?: string;
}): import("react").JSX.Element;
