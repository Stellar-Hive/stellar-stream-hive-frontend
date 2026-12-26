"use client";

import { useEffect, useId, useState } from "react";
import { getAllNicknames, setNickname } from "@/lib/addressBook";
import { getRecentRecipients } from "@/lib/recentRecipients";

export interface RecipientPickerProps {
  /** Called with the full address of the entry the user picked. */
  onSelect: (address: string) => void;
}

interface SavedEntry {
  address: string;
  nickname: string;
}

/**
 * Lists saved nicknames and recently confirmed recipients. Every entry shows its full address so
 * similarly named entries can be told apart. Removing a saved entry changes only this list; the
 * address field the user is editing is left as it is.
 */
export function RecipientPicker({ onSelect }: RecipientPickerProps) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<SavedEntry[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const panelId = useId();

  // Read browser storage after mount so the server render and the first client render match.
  useEffect(() => {
    const entries = Object.entries(getAllNicknames())
      .map(([address, nickname]) => ({ address, nickname }))
      .sort((a, b) => a.nickname.localeCompare(b.nickname));
    setSaved(entries);
    setRecent(getRecentRecipients());
  }, []);

  if (saved.length === 0 && recent.length === 0) return null;

  function pick(address: string) {
    onSelect(address);
    setOpen(false);
  }

  function removeSaved(address: string) {
    setNickname(address, "");
    setSaved((entries) => entries.filter((entry) => entry.address !== address));
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        className="text-xs text-primary underline"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? "Hide saved and recent recipients" : "Choose a saved or recent recipient"}
      </button>

      {open && (
        <div id={panelId} className="mt-2 space-y-3">
          {saved.length > 0 && (
            <section aria-label="Saved recipients">
              <h3 className="label">Saved</h3>
              <ul className="space-y-2">
                {saved.map((entry) => (
                  <li key={entry.address} className="flex items-start justify-between gap-3">
                    <button type="button" onClick={() => pick(entry.address)} className="min-w-0 text-left">
                      <span className="block text-sm">{entry.nickname}</span>
                      <span className="block break-all font-mono text-xs text-muted">{entry.address}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSaved(entry.address)}
                      aria-label={`Remove ${entry.nickname} from saved recipients`}
                      className="shrink-0 text-xs text-danger underline"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {recent.length > 0 && (
            <section aria-label="Recent recipients">
              <h3 className="label">Recent</h3>
              <ul className="space-y-2">
                {recent.map((address) => (
                  <li key={address}>
                    <button
                      type="button"
                      onClick={() => pick(address)}
                      className="block max-w-full break-all text-left font-mono text-xs"
                    >
                      {address}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
