import {
  BarChart3,
  CalendarDays,
  LayoutDashboard,
  PieChart,
  type LucideIcon,
} from 'lucide-react';

export interface NavTab {
  id: 'overview' | 'calendar' | 'analytics' | 'budgets';
  label: string;
  to: string;
  Icon: LucideIcon;
}

export const NAV_TABS: NavTab[] = [
  { id: 'overview', label: 'Overview', to: '/', Icon: LayoutDashboard },
  { id: 'calendar', label: 'Calendar', to: '/calendar', Icon: CalendarDays },
  { id: 'analytics', label: 'Analytics', to: '/analytics', Icon: BarChart3 },
  { id: 'budgets', label: 'Budgets', to: '/budgets', Icon: PieChart },
];
