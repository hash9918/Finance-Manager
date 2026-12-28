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

/**
 * Format an integer amount in minor units using Indian/locale grouping without currency symbol.
 */
export function formatMinorAmountOnly(
  amountMinor: number,
  currency: CurrencyCode = 'INR',
): string {
  const safeMinor = Number.isFinite(amountMinor) ? Math.trunc(amountMinor) : 0;
  const config = CURRENCY_CONFIG[currency];
  const major = safeMinor / config.minorUnitsPerMajor;

  return new Intl.NumberFormat(config.locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(major);
}

/**
 * Safely parse a major-unit string (e.g. "1,24,500.50" or "42.5") into integer minor units
 * using string manipulation to avoid floating-point rounding bugs.
 * Returns null if invalid or negative.
 */
export function parseMajorToMinor(
  raw: string,
  currency: CurrencyCode = 'INR',
): number | null {
  const cleaned = raw.replace(/[₹$€£,\s]/g, '').trim();
  if (!cleaned) return null;

  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(cleaned);
  if (!match) return null;

  const config = CURRENCY_CONFIG[currency];
  const wholePart = Number(match[1]);
  const fracStr = (match[2] ?? '').padEnd(2, '0');
  const fracPart = Number(fracStr);

  const minor = wholePart * config.minorUnitsPerMajor + fracPart;
  if (!Number.isSafeInteger(minor) || minor < 0) return null;
  return minor;
}
