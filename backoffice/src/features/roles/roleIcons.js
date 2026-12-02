import { Briefcase, Calculator, Crown, Package, Search, ShieldCheck, Store, } from 'lucide-react';
const LOOKS = {
    Admin: { icon: Crown, className: 'text-amber-500' },
    Manager: { icon: Briefcase, className: 'text-orange-500' },
    Cashier: { icon: Store, className: 'text-brand-600' },
    StockKeeper: { icon: Package, className: 'text-amber-600' },
    Accountant: { icon: Calculator, className: 'text-brand-600' },
    Auditor: { icon: Search, className: 'text-brand-600' },
};
/** Icon for a role row; custom roles get the shield. */
export function roleLook(name) {
    return LOOKS[name] ?? { icon: ShieldCheck, className: 'text-brand-600' };
}
//# sourceMappingURL=roleIcons.js.map