import {
  BarChart3,
  CalendarDays,
  LayoutDashboard,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';

export interface NavTab {
  id: 'overview' | 'calendar' | 'analytics' | 'manage';
  label: string;
  to: string;
  Icon: LucideIcon;
}

export const NAV_TABS: NavTab[] = [
  { id: 'overview', label: 'Overview', to: '/', Icon: LayoutDashboard },
  { id: 'calendar', label: 'Calendar', to: '/calendar', Icon: CalendarDays },
  { id: 'analytics', label: 'Analytics', to: '/analytics', Icon: BarChart3 },
  { id: 'manage', label: 'Manage', to: '/manage', Icon: SlidersHorizontal },
];
