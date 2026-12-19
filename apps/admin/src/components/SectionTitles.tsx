import { useEffect, useState } from 'react';
import { ExternalLink, ImageIcon, Loader2, RefreshCw, Search } from 'lucide-react';
import ArtworkPicker from './ArtworkPicker';
import { adminService } from '../services/adminService';
import type { ArtworkKind, HomeSectionTitleDto } from '../lib/types';

// A home row's titles as the app shows them (any kind - built-in, smart or custom), as a poster
// grid: each title opens its own admin page in a new tab, and its poster / landscape picture / logo
// can be changed here directly with the TMDB picture picker.

export interface ArtworkTarget {
  id: string;
  type: 'movie' | 'show';
  title: string;
  poster: string | null;
}

// A TMDB picture at a given size (stored ones are w500 / original).
export function tmdbSize(url: string | null | undefined, size: string): string | null {
  return url ? url.replace(/\/t\/p\/[^/]+\//, `/t/p/${size}/`) : null;
}

export function titleHref(target: { id: string; type: 'movie' | 'show' }): string {
  return target.type === 'movie' ? `/movies/${target.id}` : `/shows/${target.id}`;
}

// The picture picker for one title; saving a poster reports it back so the caller's list updates.
export function TitleArtworkPicker({
  target,
  onPosterChanged,
  onClose,
}: {
  target: ArtworkTarget;
  onPosterChanged: (url: string) => void;
  onClose: () => void;
}) {
  async function save(kind: ArtworkKind, url: string) {
    const field = kind === 'posters' ? 'poster' : kind === 'backdrops' ? 'backdrop' : 'logo';
    if (target.type === 'movie') await adminService.updateMovie(target.id, { [field]: url });
    else await adminService.updateShow(target.id, { [field]: url });
    if (field === 'poster') onPosterChanged(url);
  }
  return (
    <ArtworkPicker
      key={target.id}
      title={target.title}
      kinds={['posters', 'backdrops', 'logos']}
      load={() =>
        adminService.artworkOptions(target.type === 'movie' ? 'movies' : 'shows', target.id)
      }
      current={{ posters: target.poster }}
      onPick={save}
      onClose={onClose}
    />
  );
}

export default function SectionTitles({
  sectionId,
  maxItems,
}: {
  sectionId: string;
  maxItems: number;
}) {
  const [titles, setTitles] = useState<HomeSectionTitleDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [picking, setPicking] = useState<ArtworkTarget | null>(null);
  const [filter, setFilter] = useState('');
  const needle = normalizeForSearch(filter);
  const shown = (titles ?? [])
    .map((t, index) => ({ t, index }))
    .filter(
      ({ t }) =>
        !needle || normalizeForSearch(t.title).includes(needle) || String(t.year ?? '') === needle,
    );

  function load() {
    setLoading(true);
    setError(null);
    adminService
      .homeSectionTitles(sectionId, Math.max(40, maxItems))
      .then(setTitles)
      .catch((err) => setError(err instanceof Error ? err.message : 'تعذر جلب الأعمال.'))
      .finally(() => setLoading(false));
  }

  useEffect(load, [sectionId, maxItems]);

  return (
    <div className="mt-3 border-t border-zinc-800 pt-3">
      <div className="flex items-center gap-2 mb-3 text-xs text-zinc-400">
        <span>
          {titles ? `${titles.length} عمل` : '...'} · أول {maxItems} تظهر في الصف، والباقي في
          &quot;عرض المزيد&quot;
        </span>
        <span className="text-zinc-600">· اضغط البوستر لفتح صفحة العمل</span>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="ms-auto p-1.5 rounded-lg hover:bg-zinc-800 disabled:opacity-40"
          title="تحديث"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>
      {titles && titles.length > 1 && (
        <div className="relative mb-3">
          <Search
            size={13}
            className="absolute top-1/2 -translate-y-1/2 start-2.5 text-zinc-500 pointer-events-none"
          />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="ابحث داخل هذا القسم (اسم العمل أو السنة)..."
            className="w-full ps-8 px-3 py-2 rounded-lg text-xs bg-black border border-zinc-800 text-white"
          />
          {filter && (
            <span className="absolute top-1/2 -translate-y-1/2 end-3 text-[11px] text-zinc-400">
              {shown.length} من {titles.length}
            </span>
          )}
        </div>
      )}
      {error && <p className="text-xs text-red-400 mb-2">{error}</p>}
      {!titles && loading && (
        <div className="flex justify-center py-8 text-zinc-500">
          <Loader2 size={18} className="animate-spin" />
        </div>
      )}
      {titles && titles.length === 0 && (
        <p className="text-xs text-zinc-500">لا توجد أعمال في هذا القسم الآن.</p>
      )}
      {titles && titles.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-3 max-h-[40rem] overflow-y-auto pe-1">
          {shown.map(({ t, index }) => {
            const poster = tmdbSize(t.poster, 'w185');
            const hidden = t.status && t.status !== 'PUBLISHED';
            return (
              <div key={`${t.type}:${t.id}`} className="group">
                <a
                  href={titleHref(t)}
                  target="_blank"
                  rel="noreferrer"
                  className={`relative block aspect-[2/3] rounded-lg overflow-hidden bg-zinc-800 ring-1 ring-zinc-800 hover:ring-2 hover:ring-white transition ${
                    index >= maxItems ? 'opacity-60' : ''
                  }`}
                  title="فتح صفحة العمل"
                >
                  {poster ? (
                    <img
                      src={poster}
                      alt=""
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-zinc-600">
                      <ImageIcon size={22} />
                    </div>
                  )}
                  <span className="absolute top-1 start-1 px-1.5 rounded bg-black/70 text-[10px] font-bold">
                    {index + 1}
                  </span>
                  <span className="absolute top-1 end-1 px-1.5 rounded bg-black/70 text-[10px]">
                    {t.type === 'movie' ? 'فيلم' : 'مسلسل'}
                  </span>
                  {hidden ? (
                    <span className="absolute bottom-0 inset-x-0 bg-amber-500/90 text-black text-[10px] font-bold text-center py-0.5">
                      لن يظهر: {t.status}
                    </span>
                  ) : (
                    !t.available && (
                      <span className="absolute bottom-0 inset-x-0 bg-red-600/90 text-white text-[10px] font-bold text-center py-0.5">
                        غير متوفر في المصادر
                      </span>
                    )
                  )}
                  <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 group-hover:opacity-100 transition">
                    <ExternalLink size={18} />
                  </span>
                </a>
                <div className="mt-1.5 text-[11px] leading-tight">
                  <p className="truncate font-bold" title={t.title}>
                    {t.title}
                  </p>
                  <p className="text-zinc-500">
                    {t.year ?? '—'}
                    {t.rating != null && ` · ★ ${t.rating.toFixed(1)}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setPicking({ id: t.id, type: t.type, title: t.title, poster: t.poster })
                  }
                  className="mt-1 w-full flex items-center justify-center gap-1 px-2 py-1 rounded-md text-[11px] border border-zinc-800 hover:bg-zinc-800"
                >
                  <ImageIcon size={11} /> تغيير البوستر
                </button>
              </div>
            );
          })}
        </div>
      )}
      {picking && (
        <TitleArtworkPicker
          target={picking}
          onPosterChanged={(url) =>
            setTitles((list) =>
              list
                ? list.map((t) =>
                    t.id === picking.id && t.type === picking.type ? { ...t, poster: url } : t,
                  )
                : list,
            )
          }
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  );
}

// Arabic/English-insensitive matching: lower case, no diacritics, the alef/ya/ta-marbuta forms folded.
export function normalizeForSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}
