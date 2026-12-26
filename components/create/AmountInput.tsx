"use client";

import { useEffect, useRef, useState } from "react";
import { nativeTokenContractId, isValidStellarAddress } from "@/lib/stellar";
import { lookupTokenInfo } from "@/lib/tokens";
import { checkAmount } from "@/lib/validation";
import type { TokenInfo } from "@/types";

export interface AmountInputProps {
  amount: string;
  onAmountChange: (value: string) => void;
  token: TokenInfo;
  onTokenChange: (token: TokenInfo) => void;
  /** Reports whether a token lookup is in flight, so the form can hold off submitting until decimals are known. */
  onLookupChange?: (isLooking: boolean) => void;
  /**
   * Optional ref forwarded to the amount text input so parent components can
   * programmatically focus this field (e.g. from an "Edit" button in the
   * confirm panel — see #367).
   */
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

type Detection = "idle" | "checking" | "detected" | "manual" | "failed";

const XLM_TOKEN: TokenInfo = { contractId: nativeTokenContractId(), symbol: "XLM", decimals: 7 };

/** Total amount field plus a token selector (native XLM or a custom Stellar Asset Contract). */
export function AmountInput({ amount, onAmountChange, token, onTokenChange, onLookupChange, inputRef }: AmountInputProps) {
  const isCustomToken = token.contractId !== XLM_TOKEN.contractId;
  const [detection, setDetection] = useState<Detection>("idle");
  // Raw text for the decimals field so it can be cleared while typing; the
  // stored token.decimals is always an integer.
  const [decimalsText, setDecimalsText] = useState(String(token.decimals));
  const [copied, setCopied] = useState(false);

  // Keep the text in sync when decimals change from outside (e.g. detection).
  useEffect(() => {
    setDecimalsText(String(token.decimals));
  }, [token.decimals]);

  // Keep the latest callbacks in refs so the lookup effect depends only on the contract id.
  const onTokenChangeRef = useRef(onTokenChange);
  onTokenChangeRef.current = onTokenChange;
  const onLookupChangeRef = useRef(onLookupChange);
  onLookupChangeRef.current = onLookupChange;
  // The address the form currently holds. A lookup that resolves for any other address is
  // stale (two lookups can finish out of order) and must not touch the form.
  const currentContractRef = useRef(token.contractId);
  currentContractRef.current = token.contractId;

  // Read symbol/decimals from the token contract. Typing decimals by hand is
  // error-prone, and a wrong value silently mis-scales the deposit by 10^n.
  useEffect(() => {
    if (!isCustomToken || !isValidStellarAddress(token.contractId, "contract")) {
      setDetection("idle");
      onLookupChangeRef.current?.(false);
      return;
    }

    let cancelled = false;
    setDetection("checking");
    onLookupChangeRef.current?.(true);
    lookupTokenInfo(token.contractId).then(({ token: info, detected, failed }) => {
      if (cancelled || info.contractId !== currentContractRef.current) return;
      if (detected) onTokenChangeRef.current(info);
      setDetection(detected ? "detected" : failed ? "failed" : "manual");
      onLookupChangeRef.current?.(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isCustomToken, token.contractId]);

  const detected = detection === "detected";
  const amountCheck = amount.trim() === "" ? null : checkAmount(amount, token.decimals);
  // After switching to a token with fewer decimals the amount stays in the field; say exactly
  // which precision to correct instead of only reporting it invalid.
  const fractionDigits = amount.includes(".") ? amount.split(".")[1]!.length : 0;
  const precisionHint =
    amountCheck && !amountCheck.ok && fractionDigits > token.decimals
      ? `${token.symbol || "This token"} allows ${token.decimals} decimal place${token.decimals === 1 ? "" : "s"}; your amount has ${fractionDigits}. Remove ${fractionDigits - token.decimals} digit${fractionDigits - token.decimals === 1 ? "" : "s"} after the decimal point.`
      : null;
  const amountError = precisionHint ?? (amountCheck && !amountCheck.ok ? amountCheck.reason : null);
  const amountIsValid = amountError === null;

  const contractIdInvalid = token.contractId !== "" && !isValidStellarAddress(token.contractId, "contract");
  const contractIdError = contractIdInvalid ? "Enter a valid Stellar contract ID." : null;

  return (
    <div className="space-y-4">
      <div>
        <label className="label" htmlFor="amount">
          Total amount
        </label>
        <div className="flex gap-2">
          <input
            id="amount"
            ref={inputRef}
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(e) => onAmountChange(e.target.value)}
            placeholder="0.00"
            aria-invalid={!amountIsValid}
            aria-describedby={amountError ? "amount-error" : undefined}
            className={`input-field flex-1 ${!amountIsValid ? "border-danger" : ""}`}
          />
          <select
            aria-label="Token"
            value={isCustomToken ? "custom" : "xlm"}
            onChange={(e) => {
              if (e.target.value === "xlm") {
                onTokenChange(XLM_TOKEN);
              } else {
                onTokenChange({ contractId: "", symbol: "", decimals: 7 });
              }
            }}
            className="input-field w-32 shrink-0"
          >
            <option value="xlm">XLM</option>
            <option value="custom">Custom token</option>
          </select>
        </div>
        {amountError && (
          <p id="amount-error" className="mt-1.5 text-xs text-danger">
            {amountError}
          </p>
        )}
      </div>

      {isCustomToken && (
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-background p-4 sm:grid-cols-3">
          <div className="sm:col-span-3">
            <label className="label" htmlFor="token-contract">
              Token contract ID
            </label>
            <input
              id="token-contract"
              type="text"
              value={token.contractId}
              onChange={(e) => {
                // Drop the previous token's detection result at once so its "Detected ..."
                // line and read-only fields are not shown for the new address.
                setDetection("idle");
                onTokenChange({ ...token, contractId: e.target.value.trim() });
              }}
              placeholder="C..."
              spellCheck={false}
              aria-invalid={contractIdInvalid}
              aria-describedby={contractIdError ? "token-contract-error" : undefined}
              className={`input-field font-mono text-sm ${contractIdInvalid ? "border-danger" : ""}`}
            />
            {contractIdError && (
              <p id="token-contract-error" className="mt-1.5 text-xs text-danger">
                {contractIdError}
              </p>
            )}
            {isValidStellarAddress(token.contractId, "contract") && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                <span className="font-medium text-white">{token.symbol || "Token"}</span>
                <code className="break-all font-mono">{token.contractId}</code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard
                      ?.writeText(token.contractId)
                      .then(() => setCopied(true))
                      .catch(() => setCopied(false));
                  }}
                  className="rounded border border-border px-2 py-0.5"
                >
                  {copied ? "Copied" : "Copy address"}
                </button>
              </div>
            )}
            {detection === "checking" && (
              <p className="mt-1.5 text-xs text-muted" aria-live="polite">
                Reading token details from the contract… (details of the previous token are cleared)
              </p>
            )}
            {detected && (
              <p className="mt-1.5 text-xs text-primary">
                Detected {token.symbol} with {token.decimals} decimals from the token contract.
              </p>
            )}
            {detection === "manual" && (
              <p className="mt-1.5 text-xs text-warning">
                This contract answered, but without a usable symbol or decimals. Enter them yourself and double-check
                the decimals — a wrong value changes how much is deposited.
              </p>
            )}
            {detection === "failed" && (
              <p className="mt-1.5 text-xs text-warning" role="status">
                Couldn&apos;t reach the network to read this token, so its details are unknown. This can be retried:
                check your connection and re-enter the contract ID, or enter the symbol and decimals yourself.
              </p>
            )}
          </div>
          <div>
            <label className="label" htmlFor="token-symbol">
              Symbol
            </label>
            <input
              id="token-symbol"
              type="text"
              value={token.symbol}
              onChange={(e) => onTokenChange({ ...token, symbol: e.target.value.toUpperCase().slice(0, 12) })}
              placeholder="USDC"
              readOnly={detected}
              className="input-field"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="token-decimals">
              Decimals
            </label>
            <input
              id="token-decimals"
              type="number"
              min={0}
              max={18}
              step={1}
              value={decimalsText}
              readOnly={detected}
              onChange={(e) => {
                const raw = e.target.value;
                setDecimalsText(raw);
                const parsed = Number(raw);
                if (raw.trim() === "" || !Number.isFinite(parsed)) return;
                const decimals = Math.min(18, Math.max(0, Math.trunc(parsed)));
                if (decimals !== token.decimals) onTokenChange({ ...token, decimals });
              }}
              onBlur={() => setDecimalsText(String(token.decimals))}
              className="input-field"
            />
          </div>
        </div>
      )}
    </div>
  );
}
