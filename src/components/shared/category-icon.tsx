import {
  ArrowLeftRight,
  Banknote,
  Car,
  CreditCard,
  Hammer,
  HeartPulse,
  House,
  Landmark,
  type LucideIcon,
  Plane,
  ReceiptText,
  Scale,
  Scissors,
  ShoppingBag,
  Tag,
  Ticket,
  Utensils,
} from "lucide-react";

import { categoryColor } from "@/lib/spending/color";
import { tint } from "./tint";

const PICTURES: Record<string, LucideIcon> = {
  FOOD_AND_DRINK: Utensils,
  RENT_AND_UTILITIES: House,
  GENERAL_MERCHANDISE: ShoppingBag,
  TRANSPORTATION: Car,
  ENTERTAINMENT: Ticket,
  TRAVEL: Plane,
  GENERAL_SERVICES: ReceiptText,
  MEDICAL: HeartPulse,
  PERSONAL_CARE: Scissors,
  HOME_IMPROVEMENT: Hammer,
  BANK_FEES: Landmark,
  GOVERNMENT_AND_NON_PROFIT: Scale,
  INCOME: Banknote,
  LOAN_PAYMENTS: CreditCard,
  TRANSFER_IN: ArrowLeftRight,
  TRANSFER_OUT: ArrowLeftRight,
};

/**
 * A category's picture in its colour. The name is always written next to it, so this is hidden
 * from screen readers. Categories people made themselves share a label.
 */
export function CategoryIcon({ category, size = 28 }: { category: string | null; size?: number }) {
  const Picture = (category && PICTURES[category]) || Tag;
  return (
    <span
      className="cat-icon"
      style={{ width: size, height: size, ...tint(categoryColor(category)) }}
      aria-hidden="true"
    >
      <Picture size={Math.round(size * 0.55)} />
    </span>
  );
}
