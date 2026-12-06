import { useState } from 'react';
import { ArrowUpToLine, Check, Loader2, Undo2 } from 'lucide-react';
import { adminService } from '../services/adminService';

type State = 'idle' | 'busy' | 'done' | 'error';

// Two buttons side by side:
//  - "نقل إلى الأحدث": the title shows first in the newest lists (the app's "الأحدث" row) and steps
//    back as newer titles come out or are moved there (see the backend's admin/sourceCheck.ts promote).
//  - "إرجاع لتاريخه الأصلي": undoes that - the title goes back to its own release date, so it leaves
//    the front of "الأحدث" (unpromote). Either can be pressed again any time.
export function MoveToNewestButton({ type, id }: { type: 'movie' | 'show'; id: string }) {
  const [moveState, setMoveState] = useState<State>('idle');
  const [restoreState, setRestoreState] = useState<State>('idle');

  async function run(action: () => Promise<unknown>, setState: (s: State) => void) {
    setState('busy');
    try {
      await action();
      setState('done');
      setTimeout(() => setState('idle'), 4000);
    } catch {
      setState('error');
    }
  }

  const icon = (state: State, Idle: typeof Check) =>
    state === 'busy' ? (
      <Loader2 size={12} className="animate-spin" />
    ) : state === 'done' ? (
      <Check size={12} />
    ) : (
      <Idle size={12} />
    );

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={moveState === 'busy'}
        onClick={() => void run(() => adminService.moveToNewest(type, id), setMoveState)}
        title="يظهر العمل أول قسم «الأحدث»، ويتراجع حين تصدر أعمال أحدث منه"
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-emerald-300 border border-emerald-900 hover:bg-zinc-900 transition-colors disabled:opacity-60"
      >
        {icon(moveState, ArrowUpToLine)}
        {moveState === 'done'
          ? 'نُقل إلى الأحدث'
          : moveState === 'error'
            ? 'تعذّر، حاول مجدداً'
            : 'نقل إلى الأحدث'}
      </button>
      <button
        type="button"
        disabled={restoreState === 'busy'}
        onClick={() => void run(() => adminService.restoreOriginalDate(type, id), setRestoreState)}
        title="يخرج العمل من مقدمة «الأحدث» ويعود إلى مكانه حسب تاريخ صدوره الأصلي"
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-amber-300 border border-amber-900 hover:bg-zinc-900 transition-colors disabled:opacity-60"
      >
        {icon(restoreState, Undo2)}
        {restoreState === 'done'
          ? 'أُعيد لتاريخه الأصلي'
          : restoreState === 'error'
            ? 'تعذّر، حاول مجدداً'
            : 'إرجاع لتاريخه الأصلي'}
      </button>
    </div>
  );
}
