import { CURRENCY_CONFIG, formatMinorUnits, type CurrencyCode } from '@finmanager/shared';
import { usePrivacy } from '../../contexts/usePrivacy';

interface TooltipEntry {
  name?: string;
  value?: number;
  color?: string;
}

interface ChartTooltipProps {
  active?: boolean;
  label?: string;
  payload?: TooltipEntry[];
  currency: CurrencyCode;
}

export function ChartTooltip({
  active,
  label,
  payload,
  currency,
}: ChartTooltipProps) {
  const { privacyBlur } = usePrivacy();
  if (!active || !payload || payload.length === 0) return null;

  const symbol = CURRENCY_CONFIG[currency].symbol;

  return (
    <div className="rounded-xl border border-subtle bg-card/95 px-3 py-2 text-xs text-foreground shadow-lg backdrop-blur-md">
      {label && <p className="mb-1.5 font-medium text-muted">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-muted">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: entry.color ?? '#6366F1' }}
              />
              {entry.name}
            </span>
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {privacyBlur
                ? `${symbol} ••••••`
                : formatMinorUnits(entry.value ?? 0, currency)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
