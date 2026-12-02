import { type LucideIcon } from 'lucide-react';
type RoleLook = {
    icon: LucideIcon;
    className: string;
};
/** Icon for a role row; custom roles get the shield. */
export declare function roleLook(name: string): RoleLook;
export {};
