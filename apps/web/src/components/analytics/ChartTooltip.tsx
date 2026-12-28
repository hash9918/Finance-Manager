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
    <div className="rounded-xl border border-white/10 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-100 shadow-xl backdrop-blur-md">
      {label && <p className="mb-1 font-medium text-zinc-400">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-zinc-300">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color ?? '#6366F1' }}
              />
              {entry.name}
            </span>
            <span className="font-mono font-semibold tabular-nums text-white">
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
