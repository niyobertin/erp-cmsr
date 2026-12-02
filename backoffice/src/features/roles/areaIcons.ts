import {
  BarChart3,
  Calculator,
  FileInput,
  History,
  Package,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  Boxes,
  type LucideIcon,
} from 'lucide-react';

/** Icon per permission area ("sales", "stock", ...). */
export const AREA_ICONS: Record<string, LucideIcon> = {
  settings: Settings,
  users: Users,
  items: Package,
  sales: ShoppingCart,
  purchases: Truck,
  imports: FileInput,
  stock: Boxes,
  cash: Wallet,
  accounting: Calculator,
  reports: BarChart3,
  audit: History,
};
