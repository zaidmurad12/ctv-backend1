import { useState } from 'react';

// The "قريباً" mark of a film or series. Automatic by default (the title is marked while its
// source entries are only a trailer, "... - قريباً"); the admin can force it on or off, and that
// choice wins until set back to automatic. Saved as soon as it is changed.

type Choice = 'auto' | 'on' | 'off';

interface Props {
  override: boolean | null | undefined;
  current: boolean | undefined;
  onSave: (override: boolean | null) => Promise<void>;
}

export default function ComingSoonSelect({ override, current, onSave }: Props) {
  const [saving, setSaving] = useState(false);
  const value: Choice = override == null ? 'auto' : override ? 'on' : 'off';

  async function change(next: Choice) {
    setSaving(true);
    try {
      await onSave(next === 'auto' ? null : next === 'on');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <label className="block text-xs text-zinc-500 mb-1.5">علامة «قريباً»</label>
      <select
        value={value}
        disabled={saving}
        onChange={(e) => void change(e.target.value as Choice)}
        className="bg-black border border-zinc-800 rounded-lg py-2 px-3 text-sm outline-none focus:border-zinc-600 disabled:opacity-50"
      >
        <option value="auto">تلقائي (حالياً: {current ? 'قريباً' : 'متاح'})</option>
        <option value="on">قريباً دائماً</option>
        <option value="off">بدون «قريباً» دائماً</option>
      </select>
    </div>
  );
}
