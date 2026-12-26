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
        title="يظهر أول صف «الأحدث»، ويتراجع حين يصدر ما هو أحدث منه"
        className="btn"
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
        title="يخرج من مقدمة «الأحدث» ويعود إلى مكانه حسب تاريخ صدوره الأصلي"
        className="btn"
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
