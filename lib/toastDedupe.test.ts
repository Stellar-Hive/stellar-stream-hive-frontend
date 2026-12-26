import { describe, expect, it } from "vitest";
import { upsertTransactionToast } from "./toastDedupe";

describe("upsertTransactionToast", () => {
  it("replaces an existing toast sharing the same txHash instead of stacking", () => {
    const initial = [{ id: "1", txHash: "0xabc", message: "Submitting" }];
    const updated = upsertTransactionToast(initial, { id: "2", txHash: "0xabc", message: "Confirmed" });
    expect(updated).toEqual([{ id: "2", txHash: "0xabc", message: "Confirmed" }]);
  });

  it("appends toasts with distinct hashes", () => {
    const initial = [{ id: "1", txHash: "0xabc", message: "Submitting" }];
    const updated = upsertTransactionToast(initial, { id: "2", txHash: "0xdef", message: "Submitting" });
    expect(updated).toHaveLength(2);
  });
});
