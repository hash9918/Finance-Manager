import crypto from 'node:crypto';
import { buildTransactionHashPayload, type TransactionType } from '@finmanager/shared';

export function computeTransactionHash(params: {
  userId: string;
  occurredAtIso: string;
  amountMinor: number;
  type: TransactionType;
  categoryId: string;
  description: string;
}): string {
  const payload = buildTransactionHashPayload(params);
  return crypto.createHash('sha256').update(payload).digest('hex');
}
