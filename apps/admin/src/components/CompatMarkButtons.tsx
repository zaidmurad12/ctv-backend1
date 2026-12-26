import { useState } from 'react';
import { Check, X } from 'lucide-react';

// Manual availability mark shown on each list row: the admin tests a title in the app, then marks
// it here (true = plays from a source, false = tested and does not, null = not tested yet).
// Clicking the already-active value clears it back to "not tested".
export function CompatMarkButtons({
  value,
  onSet,
}: {
  value: boolean | null | undefined;
  onSet: (next: boolean | null) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);

  async function set(next: boolean) {
    setBusy(true);
    try {
      await onSet(value === next ? null : next);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shrink-0 inline-flex rounded-xl border border-zinc-800 overflow-hidden">
      <button
        type="button"
        disabled={busy}
        aria-pressed={value === true}
        onClick={() => void set(true)}
        className={`flex items-center justify-center w-10 h-9 ${
          value === true ? 'bg-emerald-500/20 text-emerald-400' : 'text-zinc-600 hover:text-white'
        }`}
        title="يعمل في التطبيق"
      >
        <Check size={15} />
      </button>
      <button
        type="button"
        disabled={busy}
        aria-pressed={value === false}
        onClick={() => void set(false)}
        className={`flex items-center justify-center w-10 h-9 border-s border-zinc-800 ${
          value === false ? 'bg-red-500/20 text-red-400' : 'text-zinc-600 hover:text-white'
        }`}
        title="لا يعمل في التطبيق"
      >
        <X size={15} />
      </button>
    </div>
  );
}
