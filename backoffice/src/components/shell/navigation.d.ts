import { type LucideIcon } from 'lucide-react';
import { type PermissionCode } from '@cmsr/shared';
export type NavItem = {
    label: string;
    icon: LucideIcon;
    /** Route; absent for groups and for modules not built yet. */
    to?: string;
    /** Shown only to users holding any of these codes. */
    permission?: readonly PermissionCode[];
    /** Module arrives in a later CMSR step: shown disabled with a "Soon" tag. */
    soon?: boolean;
    /** Shown only when service mode is on and the user is an Admin (CMSR-21). */
    serviceMode?: boolean;
    /** Live count shown on the row (the RRA sync queue). */
    badge?: 'outbox' | 'notices';
    children?: NavItem[];
};
/** One navigation tree for the whole back office. Each module adds its routes here as it ships. */
export declare const NAVIGATION: NavItem[];
/** Keeps only the items the user may see; groups with no visible children disappear. */
export declare function visibleNavigation(items: NavItem[], held: ReadonlySet<string>, serviceModeOn?: boolean): NavItem[];
/** Pages the user can open, flattened for search. */
export declare function destinations(items: NavItem[], parent?: string): {
    label: string;
    path: string;
    to: string;
    icon: LucideIcon;
}[];
