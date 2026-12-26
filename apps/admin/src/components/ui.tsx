import { useEffect, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, Loader2, X } from 'lucide-react';

// The top of every page: its name, one line on what it is for, and its main buttons.
export function PageHeader({
  title,
  text,
  children,
}: {
  title: string;
  text?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5 md:mb-7">
      <div className="min-w-0">
        <h1 className="text-xl md:text-2xl font-black">{title}</h1>
        {text && (
          <p className="text-xs md:text-sm text-zinc-500 mt-1.5 leading-6 max-w-2xl">{text}</p>
        )}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

const MESSAGE_MS = 4000;

// Results of what was pressed, pinned to the bottom of the screen: buttons sit anywhere on a long
// page, and a line printed at its top went unseen. A success goes away by itself, an error stays.
export function Notice({
  error,
  message,
  busy,
  onClose,
}: {
  error?: string | null;
  message?: string | null;
  busy?: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!message || error || busy) return;
    const timer = setTimeout(onClose, MESSAGE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message, error, busy]);

  if (!error && !message && !busy) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] md:inset-x-auto md:bottom-6 md:left-1/2 md:-translate-x-1/2 z-50 md:max-w-xl flex items-center gap-3 ps-4 pe-2 py-2 rounded-2xl bg-zinc-900 border border-zinc-700 shadow-2xl text-xs font-bold"
    >
      {error ? (
        <CircleAlert size={16} className="shrink-0 text-red-400" />
      ) : busy ? (
        <Loader2 size={16} className="shrink-0 animate-spin text-zinc-400" />
      ) : (
        <CircleCheck size={16} className="shrink-0 text-emerald-400" />
      )}
      <span className="flex-1 min-w-0 leading-5 py-1.5">
        {error ?? message ?? 'جارٍ التنفيذ...'}
      </span>
      {(error || !busy) && (
        <button type="button" onClick={onClose} aria-label="إغلاق" className="icon-btn w-8 h-8">
          <X size={14} />
        </button>
      )}
    </div>
  );
}

// A row of choices where exactly one is on.
export function Tabs<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="inline-flex max-w-full overflow-x-auto no-scrollbar p-1 gap-1 rounded-xl bg-[#0d0d0f] border border-zinc-800/80">
      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={`shrink-0 px-4 min-h-[36px] rounded-lg text-xs font-bold transition-colors ${
            value === key ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
