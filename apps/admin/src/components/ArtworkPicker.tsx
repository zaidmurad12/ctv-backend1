import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import type { ArtworkKind, ArtworkOption, ArtworkOptions } from '../lib/types';

// Every poster / landscape picture / logo TMDB has for a film, series or season, as a grid: click
// one and it is saved at once (onPick) and shows in the app. Languages can be filtered - most
// titles have dozens of posters in many languages. A picture from anywhere else can be given as a
// link instead (the "external link" row), for the tab that is open.

const TABS: Record<ArtworkKind, string> = {
  posters: 'البوسترات العمودية',
  backdrops: 'الصور الأفقية',
  logos: 'الشعارات',
};

const LANG_LABEL: Record<string, string> = { ar: 'عربي', en: 'إنجليزي' };
const langLabel = (lang: string | null) => (lang ? (LANG_LABEL[lang] ?? lang) : 'بلا كتابة');

interface Props {
  title: string;
  kinds: ArtworkKind[];
  load: () => Promise<ArtworkOptions>;
  // The picture in use now, per kind - marked in the grid.
  current: Partial<Record<ArtworkKind, string | null | undefined>>;
  onPick: (kind: ArtworkKind, url: string) => Promise<void>;
  onClose: () => void;
}

// TMDB urls differ only by their size segment - compare without it.
const fileOf = (url?: string | null) => (url ? url.split('/').pop() : undefined);

export default function ArtworkPicker({ title, kinds, load, current, onPick, onClose }: Props) {
  const [options, setOptions] = useState<ArtworkOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<ArtworkKind>(kinds[0]!);
  const [lang, setLang] = useState<string>('all');
  const [saving, setSaving] = useState<string | null>(null);
  const [picked, setPicked] = useState(current);
  const [link, setLink] = useState('');

  // Once per opening (the caller gives each target its own key).
  useEffect(() => {
    load()
      .then(setOptions)
      .catch((err) => setError(err instanceof Error ? err.message : 'تعذر جلب الصور من TMDB.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const list = options?.[tab] ?? [];
  const langs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of list) counts.set(o.lang ?? 'none', (counts.get(o.lang ?? 'none') ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [list]);
  const shown = lang === 'all' ? list : list.filter((o) => (o.lang ?? 'none') === lang);

  async function pick(option: ArtworkOption) {
    setSaving(option.url);
    setError(null);
    try {
      await onPick(tab, option.url);
      setPicked((p) => ({ ...p, [tab]: option.url }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل الحفظ.');
    } finally {
      setSaving(null);
    }
  }

  async function saveLink() {
    const url = link.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) {
      setError('الرابط يجب أن يبدأ بـ http:// أو https://');
      return;
    }
    setSaving(url);
    setError(null);
    try {
      await onPick(tab, url);
      setPicked((p) => ({ ...p, [tab]: url }));
      setLink('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل الحفظ.');
    } finally {
      setSaving(null);
    }
  }

  const wide = tab !== 'posters';
  const linkPreview = /^https?:\/\/\S+$/i.test(link.trim()) ? link.trim() : null;
  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-zinc-950 border border-zinc-800 rounded-2xl w-full max-w-6xl max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 p-4 border-b border-zinc-800">
          <h2 className="text-lg font-black truncate">اختيار الصور: {title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-zinc-900 text-zinc-400"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setTab(k);
                setLang('all');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                tab === k
                  ? 'bg-white text-black border-white'
                  : 'text-zinc-300 border-zinc-800 hover:bg-zinc-900'
              }`}
            >
              {TABS[k]} {options ? `(${options[k].length})` : ''}
            </button>
          ))}
        </div>
        {langs.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 px-4 pt-3">
            <span className="text-xs text-zinc-500 ml-1">اللغة:</span>
            {[['all', list.length] as [string, number], ...langs].map(([l, n]) => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                  lang === l
                    ? 'bg-zinc-200 text-black border-zinc-200'
                    : 'text-zinc-400 border-zinc-800 hover:bg-zinc-900'
                }`}
              >
                {l === 'all' ? 'الكل' : langLabel(l === 'none' ? null : l)} ({n})
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
          <span className="text-xs text-zinc-500">أو رابط خارجي ({TABS[tab]}):</span>
          <input
            dir="ltr"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void saveLink();
            }}
            placeholder="https://..."
            className="flex-1 min-w-[240px] bg-black border border-zinc-800 rounded-lg py-1.5 px-3 text-sm outline-none focus:border-zinc-600"
          />
          {linkPreview && (
            <img
              src={linkPreview}
              alt=""
              className={`h-12 rounded-md bg-zinc-900 ${wide ? 'aspect-video' : 'aspect-[2/3]'} object-cover`}
            />
          )}
          <button
            type="button"
            disabled={!link.trim() || !!saving}
            onClick={() => void saveLink()}
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white text-black disabled:opacity-40"
          >
            {saving && saving === link.trim() ? 'جارٍ الحفظ...' : 'حفظ الرابط'}
          </button>
        </div>

        <div className="p-4 overflow-y-auto">
          {error && <p className="text-sm text-red-400 mb-3">{error}</p>}
          {!options && !error && (
            <p className="flex items-center gap-2 text-sm text-zinc-500">
              <Loader2 size={14} className="animate-spin" /> جارٍ جلب الصور من TMDB...
            </p>
          )}
          {options && shown.length === 0 && (
            <p className="text-sm text-zinc-500">لا توجد صور من هذا النوع في TMDB.</p>
          )}
          <div
            className={`grid gap-3 ${wide ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4' : 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-6'}`}
          >
            {shown.map((o) => {
              const isCurrent = fileOf(picked[tab]) === fileOf(o.url);
              return (
                <button
                  key={o.url}
                  type="button"
                  disabled={!!saving}
                  onClick={() => void pick(o)}
                  className={`group relative rounded-xl overflow-hidden border-2 text-right transition-colors ${
                    isCurrent ? 'border-emerald-400' : 'border-transparent hover:border-zinc-400'
                  } ${tab === 'logos' ? 'bg-zinc-700' : 'bg-zinc-900'}`}
                >
                  <img
                    src={o.preview}
                    alt=""
                    loading="lazy"
                    className={`w-full ${wide ? 'aspect-video' : 'aspect-[2/3]'} ${tab === 'logos' ? 'object-contain p-3' : 'object-cover'}`}
                  />
                  <div className="absolute bottom-0 inset-x-0 flex items-center justify-between gap-1 px-2 py-1 bg-black/70 text-[10px] text-zinc-200">
                    <span>{o.episode != null ? `حلقة ${o.episode}` : langLabel(o.lang)}</span>
                    {o.width && o.height ? (
                      <span dir="ltr">
                        {o.width}×{o.height}
                      </span>
                    ) : null}
                  </div>
                  {isCurrent && (
                    <span className="absolute top-1.5 left-1.5 flex items-center gap-1 rounded-md bg-emerald-500 text-black text-[10px] font-black px-1.5 py-0.5">
                      <Check size={11} /> المستخدمة
                    </span>
                  )}
                  {saving === o.url && (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/60">
                      <Loader2 size={20} className="animate-spin" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
