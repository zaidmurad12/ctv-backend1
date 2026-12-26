import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import {
  ChevronLeft,
  ChevronRight,
  ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { AdminLayout } from './Sidebar';
import { CompatMarkButtons } from './CompatMarkButtons';
import { tmdbSize } from './SectionTitles';
import { Notice, PageHeader } from './ui';
import { useAuth } from '../context/AuthContext';
import { adminService } from '../services/adminService';
import { genreLabel, languageLabel, statusLabel } from '../lib/labels';
import type {
  AdminMovieFilterOptions,
  AdminMovieSummaryDto,
  AdminShowSummaryDto,
  PaginationMeta,
} from '../lib/types';

// The films list and the series list: the same page over two catalogs.
type Kind = 'movie' | 'show';
type Title = AdminMovieSummaryDto | AdminShowSummaryDto;

const KIND = {
  movie: {
    path: '/movies',
    title: 'الأفلام',
    one: 'فيلم',
    add: 'إضافة فيلم',
    example: '27205',
    empty: 'لا توجد أفلام مطابقة.',
    list: adminService.listMovies,
    filters: adminService.listMovieFilterOptions,
    importOne: adminService.importMovie,
    refresh: adminService.reimportMovie,
    update: adminService.updateMovie,
    remove: adminService.deleteMovie,
  },
  show: {
    path: '/shows',
    title: 'المسلسلات',
    one: 'مسلسل',
    add: 'إضافة مسلسل',
    example: '1399',
    empty: 'لا توجد مسلسلات مطابقة.',
    list: adminService.listShows,
    filters: adminService.listShowFilterOptions,
    importOne: adminService.importShow,
    refresh: adminService.reimportShow,
    update: adminService.updateShow,
    remove: adminService.deleteShow,
  },
} as const;

// All of these live in the URL (?search=&genre=...), so that going back from a title's page lands on
// the same filtered list.
const FILTER_KEYS = [
  'genre',
  'language',
  'sort',
  'sourceMatch',
  'contentGap',
  'status',
  'links',
] as const;
type FilterKey = (typeof FILTER_KEYS)[number];
type Filters = Record<FilterKey, string>;
const NO_FILTERS: Filters = {
  genre: '',
  language: '',
  sort: '',
  sourceMatch: '',
  contentGap: '',
  status: '',
  links: '',
};

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : fallback;

function hasOwnLink(item: Title): boolean {
  return 'hasPlayableStream' in item ? item.hasPlayableStream : item.hasAnyPlayableStream;
}

// What a viewer gets for this title: it plays (from a source or a link of its own), it is only
// announced, it was looked for and not found, or nobody has looked yet.
function AvailabilityBadge({ item }: { item: Title }) {
  if (item.comingSoon)
    return <span className="badge bg-amber-500/10 text-amber-400">يعرض قريباً</span>;
  if (item.hasSourceMatch === true || hasOwnLink(item))
    return <span className="badge bg-emerald-500/10 text-emerald-400">متوفر</span>;
  if (item.hasSourceMatch === false)
    return <span className="badge bg-red-500/10 text-red-400">غير متوفر</span>;
  return <span className="badge text-zinc-400">لم يُفحص</span>;
}

export default function TitlesList({ kind }: { kind: Kind }) {
  const k = KIND[kind];
  const router = useRouter();
  const { isLoading, user } = useAuth();
  const [items, setItems] = useState<Title[] | null>(null);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [options, setOptions] = useState<AdminMovieFilterOptions>({ genres: [], languages: [] });
  const [showFilters, setShowFilters] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const [tmdbId, setTmdbId] = useState('');
  const [importing, setImporting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey((n) => n + 1);

  // Read once router.query is there (it is empty on the first render), then kept in step below.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    if (!router.isReady || hydrated) return;
    const read = (key: string) => {
      const value = router.query[key];
      return typeof value === 'string' ? value : '';
    };
    setPage(Number(read('page')) || 1);
    setSearch(read('search'));
    setQuery(read('search'));
    setFilters(Object.fromEntries(FILTER_KEYS.map((key) => [key, read(key)])) as Filters);
    setHydrated(true);
  }, [router.isReady, router.query, hydrated]);

  useEffect(() => {
    if (user)
      k.filters()
        .then(setOptions)
        .catch(() => undefined);
  }, [user, k]);

  // The list follows the search box as it is typed, after a short pause.
  useEffect(() => {
    if (!hydrated || search.trim() === query) return;
    const timer = setTimeout(() => {
      setPage(1);
      setQuery(search.trim());
    }, 400);
    return () => clearTimeout(timer);
  }, [search, query, hydrated]);

  useEffect(() => {
    if (!user || !hydrated) return;
    let cancelled = false;
    setLoading(true);
    const hasLink = filters.links === 'own' ? true : undefined;
    k.list({
      page,
      limit: 24,
      search: query || undefined,
      genre: filters.genre || undefined,
      language: filters.language || undefined,
      sort: filters.sort || undefined,
      status: filters.status || undefined,
      hasSourceMatch:
        filters.sourceMatch === 'has-match'
          ? true
          : filters.sourceMatch === 'no-match'
            ? false
            : undefined,
      missingArabicTitle: filters.contentGap === 'no-arabic-title' ? true : undefined,
      missingArtwork: filters.contentGap === 'no-artwork' ? true : undefined,
      ...(kind === 'movie' ? { hasStream: hasLink } : { hasAnyStream: hasLink }),
    })
      .then((result) => {
        if (cancelled) return;
        setItems(result.items);
        setMeta(result.meta);
        setSelected(new Set());
      })
      .catch((err) => !cancelled && setError(errorText(err, 'تعذّر تحميل القائمة.')))
      .finally(() => !cancelled && setLoading(false));
    // Replaced, not pushed: "back" still leaves the list in one step.
    void router.replace(
      {
        pathname: k.path,
        query: Object.fromEntries(
          Object.entries({ page: page > 1 ? String(page) : '', search: query, ...filters }).filter(
            ([, value]) => value,
          ),
        ),
      },
      undefined,
      { shallow: true },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, hydrated, page, query, filters, reloadKey]);

  function goTo(next: number) {
    setPage(next);
    window.scrollTo({ top: 0 });
  }

  function setFilter(key: FilterKey, value: string) {
    setPage(1);
    setFilters((f) => ({ ...f, [key]: value }));
  }
  const activeFilters = FILTER_KEYS.filter((key) => key !== 'sort' && filters[key]).length;

  // One action on one title; the list is read again after it.
  async function act(id: string, action: () => Promise<unknown>, done: string, failed: string) {
    setBusyId(id);
    setError(null);
    try {
      await action();
      setMessage(done);
      reload();
    } catch (err) {
      setError(errorText(err, failed));
    } finally {
      setBusyId(null);
    }
  }

  async function submitImport(event: React.FormEvent) {
    event.preventDefault();
    // The number itself, or a themoviedb.org link holding it.
    const id = tmdbId.match(/\d+/)?.[0];
    if (!id) return;
    setImporting(true);
    setError(null);
    try {
      await k.importOne(id);
      setTmdbId('');
      setShowAdd(false);
      setMessage(`تمت إضافة ال${k.one}.`);
      if (page !== 1) setPage(1);
      else reload();
    } catch (err) {
      setError(errorText(err, 'فشلت الإضافة. تأكد من صحة رقم TMDB.'));
    } finally {
      setImporting(false);
    }
  }

  async function refreshSelected() {
    const ids = [...selected];
    setError(null);
    let ok = 0;
    for (const [index, id] of ids.entries()) {
      setBulk({ done: index, total: ids.length });
      try {
        await k.refresh(id);
        ok++;
      } catch {
        // One failure doesn't stop the rest.
      }
    }
    setBulk(null);
    setMessage(`تم تحديث معلومات ${ok} من ${ids.length}.`);
    reload();
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  if (isLoading || !user) return null;

  const select = (key: FilterKey, label: string, choices: Array<[string, string]>) => (
    <label className="block min-w-0">
      <span className="block text-[11px] font-semibold text-zinc-500 mb-1">{label}</span>
      <select
        value={filters[key]}
        onChange={(e) => setFilter(key, e.target.value)}
        className="field w-full"
      >
        {choices.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <AdminLayout>
      <PageHeader title={k.title} text={meta ? `${meta.total.toLocaleString('en')} ${k.one}` : ' '}>
        <button type="button" onClick={() => setShowAdd((v) => !v)} className="btn-primary">
          {showAdd ? <X size={15} /> : <Plus size={15} />}
          {showAdd ? 'إغلاق' : k.add}
        </button>
      </PageHeader>

      {showAdd && (
        <form onSubmit={submitImport} className="card p-4 mb-4">
          <label className="block text-xs text-zinc-400 mb-2" htmlFor="tmdb">
            رقم ال{k.one} في TMDB أو رابط صفحته
          </label>
          <div className="flex gap-2">
            <input
              id="tmdb"
              dir="ltr"
              autoFocus
              value={tmdbId}
              onChange={(e) => setTmdbId(e.target.value)}
              placeholder={k.example}
              className="field flex-1"
            />
            <button type="submit" disabled={importing || !tmdbId.trim()} className="btn-primary">
              {importing && <Loader2 size={14} className="animate-spin" />}
              إضافة
            </button>
          </div>
        </form>
      )}

      <div className="flex gap-2 mb-4">
        <div className="relative flex-1 min-w-0">
          <Search
            size={16}
            className="absolute start-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث بالاسم العربي أو الإنجليزي"
            className="field w-full ps-10"
          />
        </div>
        <button
          type="button"
          onClick={() => setShowFilters((v) => !v)}
          aria-expanded={showFilters}
          aria-label="الفلاتر"
          className={activeFilters ? 'btn-primary' : 'btn'}
        >
          <SlidersHorizontal size={15} />
          <span className="hidden sm:inline">الفلاتر</span>
          {activeFilters > 0 && <span>{activeFilters}</span>}
        </button>
      </div>

      {showFilters && (
        <div className="card p-4 mb-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
          {select('sort', 'الترتيب', [
            ['', 'الأحدث إصداراً'],
            ['oldest', 'الأقدم إصداراً'],
            ['rating', 'الأعلى تقييماً'],
            ['rating-asc', 'الأقل تقييماً'],
            ['popularity', 'الأكثر شهرة'],
          ])}
          {select('sourceMatch', 'التوفّر', [
            ['', 'الكل'],
            ['has-match', 'متوفر في المصادر'],
            ['no-match', 'غير متوفر'],
          ])}
          {select('genre', 'التصنيف', [
            ['', 'كل التصنيفات'],
            ...options.genres.map((g): [string, string] => [g, genreLabel(g)]),
          ])}
          {select('language', 'اللغة', [
            ['', 'كل اللغات'],
            ...options.languages.map((l): [string, string] => [l, languageLabel(l)]),
          ])}
          {select('contentGap', 'نواقص', [
            ['', 'الكل'],
            ['no-arabic-title', 'بدون اسم عربي'],
            ['no-artwork', 'بدون شعار أو صورة أفقية'],
          ])}
          {select('status', 'الحالة', [
            ['', 'الكل'],
            ['PUBLISHED', 'منشور'],
            ['DRAFT', 'مسودة'],
          ])}
          {select('links', 'روابط التشغيل', [
            ['', 'الكل'],
            ['own', 'له رابط مضاف يدوياً'],
          ])}
          <div className="flex items-end">
            <button
              type="button"
              disabled={!activeFilters && !filters.sort}
              onClick={() => {
                setPage(1);
                setFilters(NO_FILTERS);
              }}
              className="btn w-full"
            >
              مسح الفلاتر
            </button>
          </div>
        </div>
      )}

      {selected.size > 0 && (
        <div className="sticky top-2 z-20 card bg-zinc-900 flex flex-wrap items-center gap-2 p-2 ps-4 mb-3 shadow-xl">
          <span className="text-xs font-bold me-auto">
            {bulk ? `جارٍ التحديث ${bulk.done + 1} من ${bulk.total}` : `المحدد: ${selected.size}`}
          </span>
          <button
            type="button"
            disabled={!!bulk}
            onClick={() => setSelected(new Set())}
            className="btn"
          >
            إلغاء التحديد
          </button>
          <button
            type="button"
            disabled={!!bulk}
            onClick={() => void refreshSelected()}
            className="btn-primary"
          >
            {bulk ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            تحديث المعلومات
          </button>
        </div>
      )}

      {!items ? (
        !error && (
          <div className="flex justify-center py-20 text-zinc-500">
            <Loader2 size={22} className="animate-spin" />
          </div>
        )
      ) : items.length === 0 ? (
        <div className="card p-10 text-center text-zinc-500 text-sm">{k.empty}</div>
      ) : (
        <div className={`card overflow-hidden transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <label className="flex items-center gap-3 px-4 min-h-[44px] border-b border-zinc-800/80 text-xs text-zinc-500 font-semibold">
            <input
              type="checkbox"
              checked={selected.size === items.length}
              onChange={() =>
                setSelected(
                  selected.size === items.length ? new Set() : new Set(items.map((i) => i.id)),
                )
              }
              className="accent-white w-4 h-4"
            />
            تحديد الكل في هذه الصفحة
          </label>
          {items.map((item) => {
            const poster = tmdbSize(item.poster, 'w154');
            return (
              <div
                key={item.id}
                className="flex items-center gap-3 px-4 py-3 border-b last:border-b-0 border-zinc-900 hover:bg-zinc-900/40"
              >
                <input
                  type="checkbox"
                  aria-label={`تحديد ${item.title}`}
                  checked={selected.has(item.id)}
                  onChange={() => toggle(item.id)}
                  className="accent-white w-4 h-4 shrink-0"
                />
                {/* On a phone the buttons go under the name instead of squeezing it. */}
                <div className="flex-1 min-w-0 flex flex-col md:flex-row md:items-center gap-2 md:gap-4">
                  <Link
                    href={`${k.path}/${item.id}`}
                    className="flex items-center gap-3 flex-1 min-w-0"
                  >
                    <span className="w-12 aspect-[2/3] rounded-lg overflow-hidden bg-zinc-900 shrink-0 flex items-center justify-center text-zinc-700">
                      {poster ? (
                        <img
                          src={poster}
                          alt=""
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon size={16} />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold text-sm truncate">
                        {item.titleAr || item.title}
                      </span>
                      <span className="block text-xs text-zinc-500 mt-0.5 truncate">
                        {item.titleAr && item.titleAr !== item.title ? item.title : ' '}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-[11px] text-zinc-400">
                        <AvailabilityBadge item={item} />
                        {item.status !== 'PUBLISHED' && (
                          <span className="badge">{statusLabel(item.status)}</span>
                        )}
                        <span>{item.releaseDate?.slice(0, 4) ?? '—'}</span>
                        {item.rating != null && <span>★ {item.rating.toFixed(1)}</span>}
                        {'numberOfSeasons' in item && (
                          <span>
                            المواسم {item.numberOfSeasons} · الحلقات {item.numberOfEpisodes}
                          </span>
                        )}
                      </span>
                    </span>
                  </Link>
                  <div className="flex items-center gap-1 ps-[3.75rem] md:ps-0">
                    <CompatMarkButtons
                      value={item.hasSourceMatch}
                      onSet={(next) =>
                        act(
                          item.id,
                          () => k.update(item.id, { hasSourceMatch: next }),
                          'تم حفظ العلامة.',
                          'فشل الحفظ.',
                        )
                      }
                    />
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() =>
                        void act(
                          item.id,
                          () => k.refresh(item.id),
                          'تم تحديث المعلومات.',
                          'فشل التحديث.',
                        )
                      }
                      title="تحديث المعلومات من TMDB"
                      className="icon-btn"
                    >
                      <RefreshCw
                        size={15}
                        className={busyId === item.id ? 'animate-spin' : undefined}
                      />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() =>
                        confirm(`حذف «${item.titleAr || item.title}» من التطبيق؟`) &&
                        void act(
                          item.id,
                          () => k.remove(item.id),
                          `تم حذف ال${k.one}.`,
                          'فشل الحذف.',
                        )
                      }
                      title="حذف"
                      className="icon-btn hover:text-red-400"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {meta && meta.totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-5">
          <button
            type="button"
            aria-label="الصفحة السابقة"
            disabled={!meta.hasPrevious}
            onClick={() => goTo(page - 1)}
            className="btn px-3"
          >
            <ChevronRight size={16} />
          </button>
          <span className="text-xs text-zinc-400">
            صفحة {meta.page} من {meta.totalPages.toLocaleString('en')}
          </span>
          <button
            type="button"
            aria-label="الصفحة التالية"
            disabled={!meta.hasNext}
            onClick={() => goTo(page + 1)}
            className="btn px-3"
          >
            <ChevronLeft size={16} />
          </button>
        </div>
      )}

      <Notice
        error={error}
        message={message}
        onClose={() => {
          setError(null);
          setMessage(null);
        }}
      />
    </AdminLayout>
  );
}
