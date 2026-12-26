export interface TransactionToastItem {
  id: string;
  txHash?: string;
  message: string;
}

export function upsertTransactionToast(
  existing: readonly TransactionToastItem[],
  incoming: TransactionToastItem
): TransactionToastItem[] {
  if (!incoming.txHash) {
    return [...existing, incoming];
  }
  const idx = existing.findIndex((item) => item.txHash === incoming.txHash);
  if (idx === -1) {
    return [...existing, incoming];
  }
  const next = [...existing];
  next[idx] = incoming;
  return next;
}
