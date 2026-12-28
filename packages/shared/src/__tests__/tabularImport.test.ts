import { describe, expect, it } from 'vitest';
import { transactionsToCsv } from '../backup.js';
import { parseCsvText, parseCsvToBackupPayload } from '../tabularImport.js';

describe('tabularImport (CSV -> BackupPayload)', () => {
  it('round-trips FinManager exported CSV back into a valid BackupPayload', () => {
    const csv = transactionsToCsv(
      [
        {
          id: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
          userId: 'u1',
          type: 'expense',
          amountMinor: 45050,
          currency: 'INR',
          categoryId: 'c1',
          paymentMode: 'UPI',
          occurredAt: '2026-12-28T10:00:00.000Z',
          description: 'Lunch, Cafe "Special"',
          tags: ['food', 'work'],
          hash: 'h1',
          createdAt: '2026-12-28T10:00:00.000Z',
          updatedAt: '2026-12-28T10:00:00.000Z',
          deletedAt: null,
        },
      ],
      [
        {
          id: 'c1',
          userId: 'u1',
          name: 'Food',
          icon: 'Utensils',
          color: '#F97316',
          type: 'expense',
          isDefault: true,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
          deletedAt: null,
        },
      ],
    );

    const payload = parseCsvToBackupPayload(csv, { userName: 'Alice', defaultCurrency: 'INR' });
    expect(payload.schemaVersion).toBe(1);
    expect(payload.categories).toHaveLength(1);
    expect(payload.categories[0]?.name).toBe('Food');
    expect(payload.transactions).toHaveLength(1);
    expect(payload.transactions[0]).toMatchObject({
      id: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
      type: 'expense',
      amountMinor: 45050,
      paymentMode: 'UPI',
      description: 'Lunch, Cafe "Special"',
      tags: ['food', 'work'],
    });
  });

  it('parses generic bank CSV headers with negative amounts and credit/debit types', () => {
    const csv = [
      'Transaction Date,Narration,Amount,Mode,Category',
      '2026-12-20,Uber Ride,-320.50,Card,Commute',
      '2026-12-01,Freelance Payout,50000,NetBanking,Freelance',
    ].join('\n');

    const rows = parseCsvText(csv);
    expect(rows).toHaveLength(2);

    const payload = parseCsvToBackupPayload(csv);
    expect(payload.transactions).toHaveLength(2);
    expect(payload.transactions[0]).toMatchObject({
      type: 'expense',
      amountMinor: 32050,
      paymentMode: 'Card',
      description: 'Uber Ride',
    });
    expect(payload.transactions[1]).toMatchObject({
      type: 'expense',
      amountMinor: 5000000,
      paymentMode: 'NetBanking',
      description: 'Freelance Payout',
    });
  });
});
