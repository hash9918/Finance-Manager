import { z } from 'zod';

export const CurrencyCodeSchema = z.enum(['INR', 'USD', 'EUR', 'GBP']);
export type CurrencyCode = z.infer<typeof CurrencyCodeSchema>;

export interface CurrencyConfig {
  code: CurrencyCode;
  locale: string;
  symbol: string;
  minorUnitsPerMajor: number;
}

export const CURRENCY_CONFIG: Record<CurrencyCode, CurrencyConfig> = {
  INR: { code: 'INR', locale: 'en-IN', symbol: '₹', minorUnitsPerMajor: 100 },
  USD: { code: 'USD', locale: 'en-US', symbol: '$', minorUnitsPerMajor: 100 },
  EUR: { code: 'EUR', locale: 'en-IE', symbol: '€', minorUnitsPerMajor: 100 },
  GBP: { code: 'GBP', locale: 'en-GB', symbol: '£', minorUnitsPerMajor: 100 },
};

/**
 * Format an integer amount in minor units (e.g. paise for INR) into a localized currency string.
 */
export function formatMinorUnits(
  amountMinor: number,
  currency: CurrencyCode = 'INR',
): string {
  const safeMinor = Number.isFinite(amountMinor) ? Math.trunc(amountMinor) : 0;
  const config = CURRENCY_CONFIG[currency];
  const major = safeMinor / config.minorUnitsPerMajor;

  return new Intl.NumberFormat(config.locale, {
    style: 'currency',
    currency: config.code,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(major);
}
