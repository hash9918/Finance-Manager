import { Tag } from 'lucide-react';
import { CATEGORY_ICONS } from './categoryOptions';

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
