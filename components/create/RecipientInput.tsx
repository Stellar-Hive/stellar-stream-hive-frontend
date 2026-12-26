"use client";

import type { ClipboardEvent } from "react";
import { isValidRecipientAddress } from "@/lib/stellar";
import { checkRecipientNotSender } from "@/lib/validation";
import { getAllNicknames } from "@/lib/addressBook";
import { shortenAddress } from "@/lib/format";

export interface RecipientInputProps {
  value: string;
  onChange: (value: string) => void;
  /** The connected wallet's address, used to reject streaming to yourself. */
  senderAddress?: string | null;
  /**
   * Optional ref forwarded to the underlying text input so parent components
   * can programmatically focus this field (e.g. from an "Edit" button in the
   * confirm panel — see #367).
   */
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

/** Recipient address field with inline Stellar G-address validation (56 chars, base32, starts with 'G'). */
export function RecipientInput({ value, onChange, senderAddress = null, inputRef }: RecipientInputProps) {
  const touched = value.length > 0;
  const isValidAddress = isValidRecipientAddress(value);
  const selfCheck = checkRecipientNotSender(value, senderAddress);
  const isValid = isValidAddress && selfCheck.ok;

  const showAddressError = touched && !isValidAddress;
  const showSelfError = touched && isValidAddress && !selfCheck.ok;
  const hasError = showAddressError || showSelfError;
  const messageId = "recipient-error";
  // Saved recipients. Two entries may share a nickname, so each is keyed and picked by
  // its address, and the address is shown to tell them apart.
  const saved = Object.entries(getAllNicknames()).sort(
    ([addrA, nameA], [addrB, nameB]) => nameA.localeCompare(nameB) || addrA.localeCompare(addrB)
  );

  // Browsers keep line breaks and spaces copied along with an address. Strip them at the paste
  // boundary and insert only the trimmed text, leaving the characters inside the address (and
  // their case, which the checksum depends on) exactly as they were copied.
  function handlePaste(e: ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData?.getData("text") ?? "";
    const cleaned = pasted.trim();
    if (cleaned === pasted) return;

    e.preventDefault();
    const input = e.currentTarget;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    onChange(input.value.slice(0, start) + cleaned + input.value.slice(end));
  }

  return (
    <div>
      <label className="label" htmlFor="recipient">
        Recipient address
      </label>
      <input
        id="recipient"
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value.trim())}
        onPaste={handlePaste}
        placeholder="G..."
        spellCheck={false}
        autoComplete="off"
        aria-invalid={hasError}
        aria-describedby={hasError ? messageId : undefined}
        className={`input-field font-mono text-sm ${touched && !isValid ? "border-danger focus:border-danger focus:ring-danger" : ""}`}
      />
      {showAddressError && (
        <p id={messageId} className="mt-1.5 text-xs text-danger">
          Enter a valid Stellar account address — 56 characters, starting with &quot;G&quot;.
        </p>
      )}
      {showSelfError && (
        <p id={messageId} className="mt-1.5 text-xs text-danger">
          {selfCheck.reason}
        </p>
      )}
      {touched && isValid && <p className="mt-1.5 text-xs text-primary">Valid Stellar address.</p>}
      {saved.length > 0 && (
        <div role="group" aria-label="Saved recipients" className="mt-2 flex flex-wrap gap-2" suppressHydrationWarning>
          {saved.map(([address, nickname]) => (
            <button
              key={address}
              type="button"
              aria-pressed={value === address}
              onClick={() => onChange(address)}
              className={`rounded-lg border px-3 py-1 text-xs transition-colors ${
                value === address ? "border-primary bg-primary/15 text-primary" : "border-border text-muted hover:border-primary/50"
              }`}
            >
              <span className="font-medium">{nickname}</span>{" "}
              <span className="font-mono">{shortenAddress(address, 6, 6)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
