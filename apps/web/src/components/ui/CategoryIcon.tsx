import {
  Briefcase,
  Car,
  Coffee,
  CreditCard,
  Dumbbell,
  Film,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Laptop,
  Music,
  Plane,
  Receipt,
  ShoppingBag,
  ShoppingBasket,
  Smartphone,
  Sparkles,
  Tag,
  TrendingUp,
  Utensils,
  Wallet,
  Zap,
  type LucideIcon,
} from 'lucide-react';

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Utensils,
  ShoppingBasket,
  Coffee,
  Car,
  ShoppingBag,
  Home,
  Receipt,
  Zap,
  HeartPulse,
  Dumbbell,
  Film,
  Music,
  Gamepad2,
  Plane,
  GraduationCap,
  Briefcase,
  Laptop,
  TrendingUp,
  Wallet,
  CreditCard,
  Smartphone,
  Gift,
  Sparkles,
  Tag,
};

export const CATEGORY_ICON_OPTIONS = Object.keys(CATEGORY_ICONS);

export const CATEGORY_COLOR_OPTIONS = [
  '#F97316',
  '#EF4444',
  '#EC4899',
  '#A855F7',
  '#8B5CF6',
  '#6366F1',
  '#3B82F6',
  '#0EA5E9',
  '#06B6D4',
  '#14B8A6',
  '#10B981',
  '#22C55E',
  '#84CC16',
  '#F59E0B',
  '#64748B',
];

export function CategoryIcon({
  name,
  className = 'h-4 w-4',
}: {
  name: string;
  className?: string;
}) {
  const Icon = CATEGORY_ICONS[name] ?? Tag;
  return <Icon className={className} aria-hidden="true" />;
}
