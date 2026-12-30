import { useState } from 'react';
import type { UserProfile } from '@finmanager/shared';

interface UserAvatarProps {
  user: Pick<UserProfile, 'name' | 'avatarUrl'>;
  sizeClass?: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return (parts[0]?.slice(0, 2) ?? 'U').toUpperCase();
  return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase();
}

export function UserAvatar({ user, sizeClass = 'h-8 w-8 text-xs' }: UserAvatarProps) {
  const [imgError, setImgError] = useState(false);

  if (user.avatarUrl && !imgError) {
    return (
      <img
        src={user.avatarUrl}
        alt={user.name}
        onError={() => setImgError(true)}
        className={`${sizeClass} shrink-0 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/10`}
      />
    );
  }

  return (
    <div
      aria-label={user.name}
      className={`${sizeClass} flex shrink-0 items-center justify-center rounded-full bg-indigo-600 font-semibold text-white dark:bg-indigo-500`}
    >
      {getInitials(user.name)}
    </div>
  );
}
