import { type NavItem } from './navigation.js';
/** The navigation the signed-in user may see; "Service mode" only for an Admin while the server has it enabled (CMSR-21). */
export declare function useVisibleNavigation(): NavItem[];
