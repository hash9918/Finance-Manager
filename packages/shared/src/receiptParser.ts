import { parseMajorToMinor } from './currency.js';

export interface ParsedReceipt {
  amountMinor: number | null;
  merchant: string | null;
  matchedLine: string | null;
}

const TOTAL_LINE_REGEX =
  /\b(grand\s*total|net\s*total|total\s*amount|amount\s*payable|total\s*payable|total\s*due|net\s*payable|total)\b/i;
const EXCLUDE_TOTAL_REGEX = /\b(sub\s*-?\s*total|total\s*qty|total\s*items|total\s*savings|tax\s*total)\b/i;
const SECONDARY_AMOUNT_REGEX = /\b(amount|paid|balance\s*due|upi|card)\b/i;
const AMOUNT_TOKEN_REGEX = /(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi;

const MERCHANT_SKIP_REGEX =
  /^(\d+|tax\s*invoice|invoice|receipt|cash\s*memo|bill|gstin|gst\s*no|phone|tel|mob|date|time|table|order|www\.|http)/i;

function extractAmountsFromLine(line: string): number[] {
  const results: number[] = [];
  let match: RegExpExecArray | null;
  AMOUNT_TOKEN_REGEX.lastIndex = 0;

  while ((match = AMOUNT_TOKEN_REGEX.exec(line)) !== null) {
    const raw = match[1];
    if (!raw) continue;
    // Skip obvious IDs / phone numbers / years without decimals if > 10,00,000 major
    const minor = parseMajorToMinor(raw, 'INR');
    if (minor !== null && minor > 0 && minor <= 100_000_000) {
      results.push(minor);
    }
  }

  return results;
}

/**
 * Parse OCR receipt text into a best-effort integer minor amount and merchant name.
 *
 * Heuristics:
 * 1. Primary: look for lines matching TOTAL / GRAND TOTAL / NET TOTAL / AMOUNT PAYABLE
 *    (excluding SUBTOTAL / TOTAL QTY) and pick the last monetary token on that line.
 * 2. Secondary: look for AMOUNT / PAID / BALANCE DUE lines.
 * 3. Fallback: pick the largest plausible monetary amount (<= ₹10,00,000) across the receipt.
 * 4. Merchant: first clean non-numeric header line not matching invoice/GST/date boilerplate.
 */
export function parseReceiptText(rawText: string): ParsedReceipt {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return { amountMinor: null, merchant: null, matchedLine: null };
  }

  // Merchant extraction from top lines
  let merchant: string | null = null;
  for (const line of lines.slice(0, 6)) {
    const cleaned = line.replace(/[^a-zA-Z0-9\s&'.-]/g, '').trim();
    if (cleaned.length < 3 || cleaned.length > 50) continue;
    if (MERCHANT_SKIP_REGEX.test(cleaned)) continue;
    if (!/[a-zA-Z]{2,}/.test(cleaned)) continue;
    merchant = cleaned;
    break;
  }

  // Tier 1: Explicit Total lines (prefer last matching line, e.g. Grand Total after Subtotal)
  let amountMinor: number | null = null;
  let matchedLine: string | null = null;

  for (const line of lines) {
    if (TOTAL_LINE_REGEX.test(line) && !EXCLUDE_TOTAL_REGEX.test(line)) {
      const amounts = extractAmountsFromLine(line);
      const last = amounts[amounts.length - 1];
      if (last !== undefined) {
        amountMinor = last;
        matchedLine = line;
      }
    }
  }

  // Tier 2: Secondary amount lines
  if (amountMinor === null) {
    for (const line of lines) {
      if (SECONDARY_AMOUNT_REGEX.test(line)) {
        const amounts = extractAmountsFromLine(line);
        const last = amounts[amounts.length - 1];
        if (last !== undefined) {
          amountMinor = last;
          matchedLine = line;
        }
      }
    }
  }

  // Tier 3: Largest plausible amount fallback
  if (amountMinor === null) {
    let maxFound = 0;
    for (const line of lines) {
      // Skip lines that look like GSTIN, phone, or dates
      if (/\b(gstin|phone|tel|mob|date|order\s*id|txn|utr)\b/i.test(line)) continue;
      const amounts = extractAmountsFromLine(line);
      for (const amt of amounts) {
        if (amt > maxFound) {
          maxFound = amt;
          matchedLine = line;
        }
      }
    }
    if (maxFound > 0) {
      amountMinor = maxFound;
    }
  }

  return { amountMinor, merchant, matchedLine };
}
