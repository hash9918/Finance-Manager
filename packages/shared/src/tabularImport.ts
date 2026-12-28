import { ulid } from 'ulid';
import {
  BACKUP_SCHEMA_VERSION,
  type BackupCategory,
  type BackupPayload,
  type BackupTransaction,
} from './backup.js';
import { CurrencyCodeSchema, parseMajorToMinor, type CurrencyCode } from './currency.js';
import { PaymentModeSchema, type PaymentMode, type TransactionType } from './transaction.js';

export type TabularRow = Record<string, string>;

const HEADER_ALIASES: Record<string, string> = {
  date: 'date',
  occurredat: 'date',
  'occurred at': 'date',
  'transaction date': 'date',
  type: 'type',
  category: 'category',
  amount: 'amount',
  currency: 'currency',
  'payment mode': 'paymentMode',
  paymentmode: 'paymentMode',
  mode: 'paymentMode',
  method: 'paymentMode',
  description: 'description',
  note: 'description',
  notes: 'description',
  merchant: 'description',
  narration: 'description',
  tags: 'tags',
  id: 'id',
};

function normalizeHeader(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  return HEADER_ALIASES[key] ?? key;
}

/**
 * Parse RFC-4180 CSV text (supporting quoted cells, escaped "" quotes, and \r\n or \n)
 * into an array of header-keyed row objects.
 */
export function parseCsvText(csvText: string): TabularRow[] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  const text = csvText.replace(/^\uFEFF/, ''); // strip UTF-8 BOM

  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? '';
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && next === '\n') i += 1;
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((c) => c.length > 0)) {
      rows.push(currentRow);
    }
  }

  if (rows.length < 2) return [];
  const headers = (rows[0] ?? []).map(normalizeHeader);

  return rows.slice(1).map((cells) => {
    const obj: TabularRow = {};
    for (let c = 0; c < headers.length; c++) {
      const h = headers[c];
      if (h) {
        obj[h] = cells[c] ?? '';
      }
    }
    return obj;
  });
}

function parseDateToIso(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T09:00:00.000Z`;
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function parsePaymentMode(raw: string): PaymentMode {
  const trimmed = raw.trim();
  const parsed = PaymentModeSchema.safeParse(trimmed);
  if (parsed.success) return parsed.data;
  const lower = trimmed.toLowerCase();
  if (lower.includes('cash')) return 'Cash';
  if (lower.includes('card')) return 'Card';
  if (lower.includes('net') || lower.includes('bank') || lower.includes('neft') || lower.includes('imps')) {
    return 'NetBanking';
  }
  return 'UPI';
}

function parseCurrency(raw: string, fallback: CurrencyCode): CurrencyCode {
  const parsed = CurrencyCodeSchema.safeParse(raw.trim().toUpperCase());
  return parsed.success ? parsed.data : fallback;
}

/**
 * Convert parsed CSV/Excel rows into a validated BackupPayload suitable for POST /api/backup/restore.
 */
export function rowsToBackupPayload(
  rows: TabularRow[],
  options: { userName?: string; defaultCurrency?: CurrencyCode } = {},
): BackupPayload {
  const defaultCurrency = options.defaultCurrency ?? 'INR';
  const categoriesMap = new Map<string, BackupCategory>();
  const transactions: BackupTransaction[] = [];

  for (const row of rows) {
    const dateIso = parseDateToIso(row['date'] ?? '');
    if (!dateIso) continue;

    const rawAmount = (row['amount'] ?? '').trim();
    if (!rawAmount) continue;

    const isNegative = rawAmount.startsWith('-');
    const unsignedRaw = rawAmount.replace(/^[+-]/, '');
    const currency = parseCurrency(row['currency'] ?? '', defaultCurrency);
    const amountMinor = parseMajorToMinor(unsignedRaw, currency);
    if (amountMinor === null || amountMinor <= 0) continue;

    const rawType = (row['type'] ?? '').trim().toLowerCase();
    let type: TransactionType = 'expense';
    if (rawType === 'income' || rawType === 'credit' || rawType === 'cr') {
      type = 'income';
    } else if (rawType === 'expense' || rawType === 'debit' || rawType === 'dr' || isNegative) {
      type = 'expense';
    }

    const categoryName = (row['category'] ?? '').trim() || 'Imported';
    const catKey = `${categoryName.toLowerCase()}::${type}`;
    let cat = categoriesMap.get(catKey);
    if (!cat) {
      cat = {
        id: ulid(),
        name: categoryName.slice(0, 40),
        icon: 'Tag',
        color: type === 'income' ? '#10B981' : '#6366F1',
        type,
        isDefault: false,
        createdAt: dateIso,
        updatedAt: dateIso,
      };
      categoriesMap.set(catKey, cat);
    }

    const rawTags = (row['tags'] ?? '')
      .split(/[;,]/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && t.length <= 24)
      .slice(0, 10);

    const rawDesc = (row['description'] ?? '').trim().slice(0, 200);
    // Strip leading spreadsheet formula-escape apostrophe added by CSV export
    const description = rawDesc.startsWith("'") ? rawDesc.slice(1) : rawDesc;

    const rawId = (row['id'] ?? '').trim();
    const txId = rawId.length >= 10 && rawId.length <= 40 ? rawId : ulid();

    transactions.push({
      id: txId,
      type,
      amountMinor,
      currency,
      categoryId: cat.id,
      paymentMode: parsePaymentMode(row['paymentMode'] ?? ''),
      occurredAt: dateIso,
      description,
      tags: rawTags,
      createdAt: dateIso,
      updatedAt: dateIso,
    });
  }

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    user: {
      name: options.userName ?? 'User',
      defaultCurrency,
    },
    categories: Array.from(categoriesMap.values()),
    transactions,
    budgets: [],
    recurringRules: [],
  };
}

export function parseCsvToBackupPayload(
  csvText: string,
  options: { userName?: string; defaultCurrency?: CurrencyCode } = {},
): BackupPayload {
  const rows = parseCsvText(csvText);
  return rowsToBackupPayload(rows, options);
}
