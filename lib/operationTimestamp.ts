export function formatConfirmationTimestamp(enteredAtMs: number): string {
  if (!Number.isFinite(enteredAtMs) || enteredAtMs <= 0) {
    return "Entered confirmation just now";
  }
  const iso = new Date(enteredAtMs).toISOString().replace("T", " ").slice(0, 19);
  return `Entered confirmation at ${iso} UTC`;
}
