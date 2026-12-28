import { formatMinorUnits, type CurrencyCode } from '@finmanager/shared';
import { usePrivacy } from '../../contexts/usePrivacy';

interface MoneyTextProps {
  amountMinor: number;
  currency?: CurrencyCode;
  type?: 'income' | 'expense' | 'neutral';
  showSign?: boolean;
  className?: string;
}

export function MoneyText({
  amountMinor,
  currency = 'INR',
  type = 'neutral',
  showSign = false,
  className = '',
}: MoneyTextProps) {
  const { privacyBlur } = usePrivacy();
  const formatted = formatMinorUnits(Math.abs(amountMinor), currency);
  const sign =
    showSign && type === 'expense'
      ? '-'
      : showSign && type === 'income'
        ? '+'
        : amountMinor < 0
          ? '-'
          : '';

  const colorClass =
    type === 'income'
      ? 'text-income'
      : type === 'expense'
        ? 'text-expense'
        : 'text-foreground';

  return (
    <span
      className={`font-mono tabular-nums transition-[filter] duration-200 ${colorClass} ${
        privacyBlur ? 'select-none blur-sm' : ''
      } ${className}`}
    >
      {sign}
      {formatted}
    </span>
  );
}
