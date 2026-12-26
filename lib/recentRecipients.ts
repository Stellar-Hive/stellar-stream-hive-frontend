import { isValidRecipientAddress } from "@/lib/stellar";

/**
 * Recipient addresses from stream creations this browser has seen confirmed on chain. Kept in
 * localStorage only (never sent anywhere), most recent first, without duplicates.
 */
const RECENT_RECIPIENTS_KEY = "stream-hive:recent-recipients";
const MAX_RECENT_RECIPIENTS = 5;

/** Recently confirmed recipients, most recent first. Empty when storage is unavailable. */
export function getRecentRecipients(): string[] {
  if (typeof window === "undefined") return [];

  try {
    const stored = localStorage.getItem(RECENT_RECIPIENTS_KEY);
    if (!stored) return [];
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && isValidRecipientAddress(item))
      .slice(0, MAX_RECENT_RECIPIENTS);
  } catch {
    return [];
  }
}

/**
 * Add a recipient after its stream creation has been confirmed. Call this only once the
 * transaction is confirmed, never while it is still being signed or submitted.
 */
export function recordRecentRecipient(address: string): void {
  if (typeof window === "undefined") return;
  if (!isValidRecipientAddress(address)) return;

  try {
    const next = [address, ...getRecentRecipients().filter((item) => item !== address)].slice(
      0,
      MAX_RECENT_RECIPIENTS
    );
    localStorage.setItem(RECENT_RECIPIENTS_KEY, JSON.stringify(next));
  } catch {
    // localStorage unavailable
  }
}
