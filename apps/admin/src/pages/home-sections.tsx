import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  ChevronsLeft,
  ChevronsRight,
  Eye,
  EyeOff,
  ExternalLink,
  ImageIcon,
  LayoutGrid,
  Loader2,
  Plus,
  Search,
  Settings2,
  Trash2,
  Undo2,
  Check,
  X,
} from 'lucide-react';
import { AdminLayout } from '../components/Sidebar';
import { useAuth } from '../context/AuthContext';
import SectionTitles, {
  TitleArtworkPicker,
  normalizeForSearch,
  titleHref,
  tmdbSize,
  type ArtworkTarget,
} from '../components/SectionTitles';
import { Notice, PageHeader, Tabs } from '../components/ui';
import { adminService } from '../services/adminService';
import { genreLabel, languageLabel, statusLabel } from '../lib/labels';
import type {
  HomeSectionMissingTitle,
  AdminMovieSummaryDto,
  AdminShowSummaryDto,
  HomeSectionDto,
  HomeSectionImportSpec,
  HomeSectionItemDto,
  HomeSectionKind,
  HomeSectionListPreview,
  HomeSectionRule,
  RulePreviewItem,
} from '../lib/types';

const KIND_LABEL: Record<HomeSectionKind, string> = {
  RECENT: 'تلقائي',
  POPULAR: 'تلقائي',
  TOP_RATED: 'تلقائي',
  SERIES: 'تلقائي',
  CUSTOM: 'قائمة يدوية',
  RULE: 'ذكي',
};

const BUILTIN_DEFAULTS: Record<
  Exclude<HomeSectionKind, 'CUSTOM' | 'RULE'>,
  { ar: string; en: string }
> = {
  RECENT: { ar: 'الأحدث', en: 'Recently Added' },
  POPULAR: { ar: 'الأكثر شعبية', en: 'Trending' },
  TOP_RATED: { ar: 'الأعلى تقييمًا', en: 'Top Rated' },
  SERIES: { ar: 'المسلسلات', en: 'TV Shows' },
};

const PRESET_LABEL: Record<string, string> = {
  'top-rated-movies': 'أفضل الأفلام في التاريخ (الأعلى تقييماً)',
  'popular-movies': 'الأفلام الأكثر شعبية',
  'now-playing-movies': 'أفلام تُعرض الآن في السينما',
  'upcoming-movies': 'أفلام قادمة',
  'trending-movies-week': 'أفلام رائجة هذا الأسبوع',
  'top-rated-tv': 'أفضل المسلسلات في التاريخ (الأعلى تقييماً)',
  'popular-tv': 'المسلسلات الأكثر شعبية',
  'on-the-air-tv': 'مسلسلات تُعرض حالياً',
  'trending-tv-week': 'مسلسلات رائجة هذا الأسبوع',
};

const inputCls = 'field';
const btnCls = 'btn';
const primaryCls = 'btn-primary';

type ImportSource = 'preset' | 'list' | 'discover' | 'imdb';

// Every distinct IMDb title id (tt1234567) in a pasted text / exported CSV / page source, in order of appearance.
function extractImdbIds(text: string): string[] {
  return [...new Set(text.match(/tt\d{7,10}/g) ?? [])];
}

type ImdbSort = 'list' | 'rating' | 'added' | 'popularity' | 'year';

const IMDB_SORT_LABEL: Record<ImdbSort, string> = {
  list: 'ترتيب القائمة نفسه',
  rating: 'الأعلى تقييماً (IMDb)',
  added: 'الأحدث إضافة إلى القائمة',
  popularity: 'الأكثر شعبية (عدد الأصوات)',
  year: 'الأحدث سنة إصدار',
};

interface ImdbRow {
  id: string;
  title: string;
  position: number;
  rating: number | null;
  votes: number | null;
  added: number | null;
  year: number | null;
}

// RFC 4180 CSV: quoted fields may hold commas, newlines and doubled quotes (IMDb's Description column does).
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

// An IMDb list export (Position, Const, Created, ..., IMDb Rating, Year, Num Votes) -> its rows.
// Anything else (pasted ids, page source) -> bare ids in order of appearance, no sort data.
function parseImdbList(text: string): { rows: ImdbRow[]; hasColumns: boolean } {
  const table = parseCsv(text.replace(/^\uFEFF/, ''));
  const header = (table[0] ?? []).map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);
  const idCol = col('const');
  if (idCol < 0) {
    return {
      rows: extractImdbIds(text).map((id, index) => ({
        id,
        title: '',
        position: index,
        rating: null,
        votes: null,
        added: null,
        year: null,
      })),
      hasColumns: false,
    };
  }
  const num = (row: string[], c: number) => {
    if (c < 0) return null;
    const value = Number((row[c] ?? '').replace(/,/g, '').trim());
    return (row[c] ?? '').trim() && Number.isFinite(value) ? value : null;
  };
  const seen = new Set<string>();
  const rows: ImdbRow[] = [];
  table.slice(1).forEach((row, index) => {
    const id = (row[idCol] ?? '').trim();
    if (!/^tt\d{6,10}$/.test(id) || seen.has(id)) return;
    seen.add(id);
    const created = Date.parse(row[col('created')] ?? '');
    rows.push({
      id,
      title: (row[col('title')] ?? '').trim(),
      position: num(row, col('position')) ?? index + 1,
      rating: num(row, col('imdb rating')),
      votes: num(row, col('num votes')),
      added: Number.isFinite(created) ? created : null,
      year: num(row, col('year')),
    });
  });
  return { rows, hasColumns: true };
}

// Descending by the chosen column; titles missing it go last, ties keep the list's own order.
function sortImdbRows(rows: ImdbRow[], sort: ImdbSort): ImdbRow[] {
  const byPosition = [...rows].sort((a, b) => a.position - b.position);
  if (sort === 'list') return byPosition;
  const key: Record<Exclude<ImdbSort, 'list'>, (r: ImdbRow) => number | null> = {
    rating: (r) => r.rating,
    added: (r) => r.added,
    popularity: (r) => r.votes,
    year: (r) => r.year,
  };
  const pick = key[sort];
  return byPosition.sort((a, b) => {
    const x = pick(a);
    const y = pick(b);
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
    return y - x;
  });
}

const LANGUAGE_EN: Record<string, string> = {
  ar: 'Arabic',
  tr: 'Turkish',
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  hi: 'Hindi',
  ko: 'Korean',
  ja: 'Japanese',
  zh: 'Chinese',
  cn: 'Chinese',
  ru: 'Russian',
  pt: 'Portuguese',
  fa: 'Persian',
  ur: 'Urdu',
  th: 'Thai',
  he: 'Hebrew',
  nl: 'Dutch',
  sv: 'Swedish',
  pl: 'Polish',
  id: 'Indonesian',
};
const MEDIA_LABEL: Record<HomeSectionRule['media'], { ar: string; en: string }> = {
  movie: { ar: 'الأفلام', en: 'Movies' },
  series: { ar: 'المسلسلات', en: 'Series' },
  all: { ar: 'الأفلام والمسلسلات', en: 'Movies & Series' },
};
const SORT_LABEL: Record<HomeSectionRule['sort'], string> = {
  newest: 'الأحدث إصداراً',
  rating: 'الأعلى تقييماً',
  popularity: 'الأكثر شعبية',
  sourceAdded: 'مضاف حديثاً في المصادر',
};

function ruleTitles(rule: HomeSectionRule): { ar: string; en: string } {
  // (the minimum rating is a filter, not part of the auto name)
  const media = MEDIA_LABEL[rule.media];
  const langAr = rule.language ? ` ${languageLabel(rule.language)}` : '';
  const langEn = rule.language ? `${LANGUAGE_EN[rule.language] ?? rule.language} ` : '';
  if (rule.sort === 'sourceAdded') {
    if (rule.media === 'movie') return { ar: 'أفلام مضافة حديثاً', en: 'Recently Added Movies' };
    if (rule.media === 'series') return { ar: 'مسلسلات مضافة حديثاً', en: 'Recently Added Series' };
    return { ar: 'مضاف حديثاً', en: 'Recently Added' };
  }
  if (rule.sort === 'newest')
    return { ar: `أحدث ${media.ar}${langAr}`, en: `Newest ${langEn}${media.en}` };
  if (rule.sort === 'rating')
    return { ar: `${media.ar}${langAr} الأعلى تقييماً`, en: `Top Rated ${langEn}${media.en}` };
  return { ar: `${media.ar}${langAr} الأكثر شعبية`, en: `Most Popular ${langEn}${media.en}` };
}

// A row defined by a rule ("newest Arabic movies") instead of a fixed list: the app recomputes it from the
// live catalog every time, so it never goes stale and new imports appear in it by themselves.
function SmartSectionForm({
  busy,
  onCreate,
}: {
  busy: boolean;
  onCreate: (input: {
    titleAr: string;
    titleEn: string;
    maxItems: number;
    rule: HomeSectionRule;
  }) => void;
}) {
  const [media, setMedia] = useState<HomeSectionRule['media']>('movie');
  const [sort, setSort] = useState<HomeSectionRule['sort']>('newest');
  const [language, setLanguage] = useState('');
  const [genre, setGenre] = useState('');
  const [country, setCountry] = useState('');
  const [person, setPerson] = useState('');
  const [collection, setCollection] = useState('');
  const [yearFrom, setYearFrom] = useState('');
  const [yearTo, setYearTo] = useState('');
  const [count, setCount] = useState('20');
  const [minRating, setMinRating] = useState('');
  const [minVotes, setMinVotes] = useState('');
  const [preview, setPreview] = useState<RulePreviewItem[] | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [languages, setLanguages] = useState<string[]>([]);
  const [genres, setGenres] = useState<string[]>([]);
  const [titleAr, setTitleAr] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [namesEdited, setNamesEdited] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([adminService.listMovieFilterOptions(), adminService.listShowFilterOptions()])
      .then(([m, sh]) => {
        setLanguages([...new Set([...m.languages, ...sh.languages])].filter(Boolean).sort());
        setGenres([...new Set([...m.genres, ...sh.genres])].filter(Boolean).sort());
      })
      .catch(() => undefined);
  }, []);

  const rule: HomeSectionRule = {
    media,
    sort,
    language: language || undefined,
    genre: genre || undefined,
    country: country || undefined,
    person: person || undefined,
    collection: collection || undefined,
    yearFrom: Number(yearFrom) >= 1888 ? Number(yearFrom) : undefined,
    yearTo: Number(yearTo) >= 1888 ? Number(yearTo) : undefined,
    minRating: Number(minRating) > 0 ? Number(minRating) : undefined,
    minVotes: minVotes !== '' && Number(minVotes) >= 0 ? Number(minVotes) : undefined,
  };
  const ruleKey = JSON.stringify(rule);
  const suggested = ruleTitles(rule);
  useEffect(() => {
    if (!namesEdited) {
      setTitleAr(suggested.ar);
      setTitleEn(suggested.en);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media, sort, language, genre, country, person, collection, yearFrom, yearTo, namesEdited]);

  async function generateWithAi() {
    if (aiPrompt.trim().length < 3) return;
    setAiBusy(true);
    setAiError(null);
    try {
      const plan = await adminService.planAiHomeSection(aiPrompt.trim());
      setMedia(plan.rule.media);
      setSort(plan.rule.sort);
      setLanguage(plan.rule.language ?? '');
      setGenre(plan.rule.genre ?? '');
      setCountry(plan.rule.country ?? '');
      setPerson(plan.rule.person ?? '');
      setCollection(plan.rule.collection ?? '');
      setYearFrom(plan.rule.yearFrom?.toString() ?? '');
      setYearTo(plan.rule.yearTo?.toString() ?? '');
      setMinRating(plan.rule.minRating?.toString() ?? '');
      setMinVotes(plan.rule.minVotes?.toString() ?? '');
      setCount(plan.maxItems.toString());
      setNamesEdited(true);
      setTitleAr(plan.titleAr);
      setTitleEn(plan.titleEn);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'تعذّر إنشاء اقتراح القسم.');
    } finally {
      setAiBusy(false);
    }
  }

  // Shows what the row would contain right now, so an empty result is obvious before the row is created.
  useEffect(() => {
    let cancelled = false;
    setPreviewLoading(true);
    const timer = setTimeout(() => {
      adminService
        .previewHomeRule(JSON.parse(ruleKey) as HomeSectionRule, 12)
        .then((items) => !cancelled && setPreview(items))
        .catch(() => !cancelled && setPreview(null))
        .finally(() => !cancelled && setPreviewLoading(false));
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [ruleKey]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input
          value={aiPrompt}
          onChange={(e) => setAiPrompt(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void generateWithAi()}
          placeholder="مثال: أفضل 50 فيلماً عربياً كلاسيكياً أو أفلام عادل إمام"
          className={`${inputCls} flex-1 basis-full sm:basis-0`}
        />
        <button
          className={btnCls}
          disabled={busy || aiBusy || aiPrompt.trim().length < 3}
          onClick={() => void generateWithAi()}
        >
          {aiBusy ? 'جارٍ التحليل…' : 'إنشاء الشروط بالذكاء الاصطناعي'}
        </button>
      </div>
      {aiError && <p className="text-xs text-red-400">{aiError}</p>}
      <p className="text-[11px] text-zinc-500">
        يحوّل الوصف إلى فلاتر قابلة للمراجعة والتعديل. محتوى القسم يتجدد تلقائياً مع تحديث الكتالوج.
      </p>
      <div className="form-grid">
        <select
          value={media}
          onChange={(e) => setMedia(e.target.value as HomeSectionRule['media'])}
          className={inputCls}
        >
          <option value="movie">أفلام</option>
          <option value="series">مسلسلات</option>
          <option value="all">أفلام ومسلسلات</option>
        </select>
        <select value={language} onChange={(e) => setLanguage(e.target.value)} className={inputCls}>
          <option value="">كل اللغات</option>
          {languages.map((code) => (
            <option key={code} value={code}>
              {languageLabel(code)}
            </option>
          ))}
        </select>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as HomeSectionRule['sort'])}
          className={inputCls}
        >
          {(Object.keys(SORT_LABEL) as Array<HomeSectionRule['sort']>).map((key) => (
            <option key={key} value={key}>
              {SORT_LABEL[key]}
            </option>
          ))}
        </select>
        <select value={genre} onChange={(e) => setGenre(e.target.value)} className={inputCls}>
          <option value="">كل التصنيفات</option>
          {genres.map((g) => (
            <option key={g} value={g}>
              {genreLabel(g)}
            </option>
          ))}
        </select>
        <input
          value={country}
          onChange={(e) => setCountry(e.target.value)}
          placeholder="الدولة"
          className={`${inputCls} w-32`}
        />
        <input
          value={person}
          onChange={(e) => setPerson(e.target.value)}
          placeholder="ممثل أو مخرج"
          className={`${inputCls} w-40`}
        />
        <input
          value={collection}
          onChange={(e) => setCollection(e.target.value)}
          placeholder="سلسلة أفلام"
          className={`${inputCls} w-40`}
        />
        <label className="text-xs text-zinc-400 flex items-center gap-2">
          السنوات
          <input
            value={yearFrom}
            onChange={(e) => setYearFrom(e.target.value)}
            placeholder="من"
            className={`${inputCls} w-16`}
            dir="ltr"
          />
          <input
            value={yearTo}
            onChange={(e) => setYearTo(e.target.value)}
            placeholder="إلى"
            className={`${inputCls} w-16`}
            dir="ltr"
          />
        </label>
        <label className="text-xs text-zinc-400 flex items-center gap-2">
          عدد العناصر
          <input
            value={count}
            onChange={(e) => setCount(e.target.value)}
            className={`${inputCls} w-16`}
            dir="ltr"
          />
        </label>
        <label className="text-xs text-zinc-400 flex items-center gap-2">
          أقل تقييم (اختياري)
          <input
            value={minRating}
            onChange={(e) => setMinRating(e.target.value)}
            placeholder="7"
            className={`${inputCls} w-16`}
            dir="ltr"
          />
        </label>
        <label className="text-xs text-zinc-400 flex items-center gap-2">
          أقل عدد أصوات (اختياري)
          <input
            value={minVotes}
            onChange={(e) => setMinVotes(e.target.value)}
            placeholder="تلقائي"
            className={`${inputCls} w-20`}
            dir="ltr"
          />
        </label>
      </div>
      <div className="text-[11px] text-zinc-500">
        {previewLoading ? (
          <span className="flex items-center gap-1.5">
            <Loader2 size={11} className="animate-spin" /> جارٍ حساب النتائج...
          </span>
        ) : preview === null ? null : preview.length === 0 ? (
          <span className="text-amber-400">
            لا يوجد ما يطابق حالياً - خفّف الشروط (أقل تقييم / تصنيف).
          </span>
        ) : (
          <span>
            المعاينة ({preview.length}+):{' '}
            {preview
              .map((p) => `${p.title}${p.rating ? ` ★${p.rating.toFixed(1)}` : ''}`)
              .join(' · ')}
          </span>
        )}
      </div>
      <div className="form-grid">
        <input
          value={titleAr}
          onChange={(e) => {
            setNamesEdited(true);
            setTitleAr(e.target.value);
          }}
          placeholder="الاسم بالعربية"
          className={`${inputCls} w-64`}
        />
        <input
          value={titleEn}
          onChange={(e) => {
            setNamesEdited(true);
            setTitleEn(e.target.value);
          }}
          placeholder="Name in English"
          className={`${inputCls} w-64`}
          dir="ltr"
        />
      </div>
      <button
        className={primaryCls}
        disabled={busy || !titleAr.trim() || !titleEn.trim()}
        onClick={() =>
          onCreate({
            titleAr: titleAr.trim(),
            titleEn: titleEn.trim(),
            maxItems: Math.min(100, Math.max(1, Number(count) || 20)),
            rule,
          })
        }
      >
        إنشاء القسم الذكي
      </button>
    </div>
  );
}

// Shared by "add a new row" and "replace this row's contents" - the same three TMDB sources.
function ImportForm({
  onSubmit,
  busy,
  submitLabel,
  onListName,
}: {
  onSubmit: (spec: HomeSectionImportSpec) => void;
  busy: boolean;
  submitLabel: string;
  // Called with the TMDB list's own name once a pasted link resolves, so a new row can be named after it.
  onListName?: (name: string) => void;
}) {
  const [source, setSource] = useState<ImportSource>('preset');
  const [preset, setPreset] = useState('top-rated-movies');
  const [listId, setListId] = useState('');
  const [kind, setKind] = useState<'movie' | 'tv'>('movie');
  const [year, setYear] = useState('');
  const [language, setLanguage] = useState('');
  const [genres, setGenres] = useState('');
  const [keywords, setKeywords] = useState('');
  const [minVotes, setMinVotes] = useState('');
  const [minRating, setMinRating] = useState('');
  const [limit, setLimit] = useState('50');
  const [imdbText, setImdbText] = useState('');
  const [imdbSort, setImdbSort] = useState<ImdbSort>('list');
  const [imdbCount, setImdbCount] = useState('');
  const imdbList = parseImdbList(imdbText);
  const imdbIds = sortImdbRows(imdbList.rows, imdbList.hasColumns ? imdbSort : 'list').map(
    (row) => row.id,
  );
  const imdbTake = Math.min(500, Math.max(1, Number(imdbCount) || imdbIds.length || 1));
  const [preview, setPreview] = useState<HomeSectionListPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Paste a TMDB list link (or its number) and everything inside it shows up right away - each item
  // marked as already in the catalog or about to be imported - before anything is imported.
  useEffect(() => {
    if (source !== 'list' || !/\d/.test(listId)) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);
    const timer = setTimeout(() => {
      adminService
        .previewTmdbList(listId)
        .then((result) => {
          if (cancelled) return;
          setPreview(result);
          setLimit(String(Math.min(500, result.total || result.items.length)));
          if (result.name) onListName?.(result.name);
        })
        .catch((err) => {
          if (cancelled) return;
          setPreview(null);
          setPreviewError(err instanceof Error ? err.message : 'تعذّر جلب القائمة من TMDB.');
        })
        .finally(() => {
          if (!cancelled) setPreviewLoading(false);
        });
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, listId]);

  function submit() {
    const spec: HomeSectionImportSpec = {
      source,
      limit: Math.min(500, Math.max(1, Number(limit) || 50)),
      // Owner's choice: titles not in the app are only listed as a note, never imported.
      importMissing: false,
    };
    if (source === 'preset') spec.preset = preset;
    if (source === 'list') spec.listId = listId;
    if (source === 'imdb') {
      spec.imdbIds = imdbIds.slice(0, imdbTake);
      spec.limit = spec.imdbIds.length;
    }
    if (source === 'discover') {
      spec.kind = kind;
      if (year) spec.year = Number(year);
      if (language) spec.language = language;
      if (genres) spec.genres = genres;
      if (keywords) spec.keywords = keywords;
      if (minVotes) spec.minVotes = Number(minVotes);
      if (minRating) spec.minRating = Number(minRating);
    }
    onSubmit(spec);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <select
          value={source}
          onChange={(e) => setSource(e.target.value as ImportSource)}
          className={inputCls}
        >
          <option value="preset">قائمة جاهزة من TMDB</option>
          <option value="list">قائمة TMDB برقمها أو رابطها</option>
          <option value="discover">استعلام مخصص (سنة / لغة / تصنيف)</option>
          <option value="imdb">قائمة IMDb (ملف CSV أو أرقام tt)</option>
        </select>
        {source !== 'imdb' && (
          <label className="text-xs text-zinc-400 flex items-center gap-2">
            عدد العناصر
            <input
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              className={`${inputCls} w-20`}
              dir="ltr"
            />
          </label>
        )}
      </div>

      {source === 'imdb' && (
        <div className="space-y-2">
          <p className="text-[11px] text-zinc-500 leading-relaxed">
            موقع IMDb يمنع الخوادم من قراءة صفحاته، لذلك تُستورد القائمة من ملفها: افتح القائمة في
            المتصفح ← اضغط ⋯ ← Export ← يُنزَّل ملف CSV، ثم اختره هنا (أو الصق محتواه / أرقام tt
            يدوياً). مع ملف CSV يمكن ترتيب الصف حسب التقييم أو تاريخ الإضافة أو الشعبية.
          </p>
          <input
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            className="text-xs text-zinc-400"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) setImdbText(await file.text());
            }}
          />
          <textarea
            value={imdbText}
            onChange={(e) => setImdbText(e.target.value)}
            placeholder="tt0111161, tt0068646, ..."
            rows={4}
            className={`${inputCls} w-full font-mono`}
            dir="ltr"
          />
          <div className="form-grid">
            <label className="text-xs text-zinc-400 flex items-center gap-2">
              الترتيب
              <select
                value={imdbList.hasColumns ? imdbSort : 'list'}
                onChange={(e) => setImdbSort(e.target.value as ImdbSort)}
                disabled={!imdbList.hasColumns}
                className={inputCls}
              >
                {(Object.keys(IMDB_SORT_LABEL) as ImdbSort[]).map((key) => (
                  <option key={key} value={key}>
                    {IMDB_SORT_LABEL[key]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-zinc-400 flex items-center gap-2">
              عدد العناصر
              <input
                value={imdbCount}
                onChange={(e) => setImdbCount(e.target.value)}
                placeholder={String(Math.min(500, imdbIds.length || 0))}
                className={`${inputCls} w-20`}
                dir="ltr"
              />
            </label>
          </div>
          <p className="text-[11px] text-zinc-400">
            {imdbIds.length === 0
              ? 'لم يُعثر على أي رقم tt بعد.'
              : `تم العثور على ${imdbIds.length} عنوان، سيُطابَق أول ${Math.min(imdbTake, imdbIds.length)} مع التطبيق (غير الموجود يُذكر ولا يُستورد).` +
                (imdbList.hasColumns ? '' : ' (الترتيب متاح فقط مع ملف CSV المصدَّر من IMDb)')}
          </p>
          {imdbList.hasColumns && imdbIds.length > 0 && (
            <ol
              className="text-[11px] text-zinc-500 list-decimal pr-5 max-h-32 overflow-auto"
              dir="ltr"
            >
              {sortImdbRows(imdbList.rows, imdbSort)
                .slice(0, 10)
                .map((row) => (
                  <li key={row.id}>
                    {row.title || row.id}
                    {row.rating != null ? ` · ★${row.rating}` : ''}
                    {row.votes != null ? ` · ${row.votes.toLocaleString()} votes` : ''}
                    {row.year != null ? ` · ${row.year}` : ''}
                  </li>
                ))}
            </ol>
          )}
        </div>
      )}

      {source === 'preset' && (
        <select value={preset} onChange={(e) => setPreset(e.target.value)} className={inputCls}>
          {Object.entries(PRESET_LABEL).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      )}

      {source === 'list' && (
        <div>
          <input
            value={listId}
            onChange={(e) => setListId(e.target.value)}
            placeholder="https://www.themoviedb.org/list/634  أو  634"
            className={`${inputCls} w-full`}
            dir="ltr"
          />
          <p className="text-[11px] text-zinc-500 mt-1">
            أي قائمة عامة على موقع TMDB (مثل قوائم جوائز الإيمي أو الأوسكار التي ينشئها المستخدمون).
            افتح القائمة على الموقع وانسخ رابطها هنا.
          </p>
          {previewLoading && (
            <p className="text-[11px] text-zinc-500 mt-2 flex items-center gap-1.5">
              <Loader2 size={11} className="animate-spin" /> جارٍ جلب القائمة...
            </p>
          )}
          {previewError && <p className="text-[11px] text-red-400 mt-2">{previewError}</p>}
          {preview && (
            <div className="mt-3 border border-zinc-800 rounded-xl p-3">
              <p className="text-xs font-bold">
                {preview.name || 'قائمة بدون اسم'}{' '}
                <span className="text-zinc-500 font-normal">· {preview.total} عنوان</span>
              </p>
              {preview.description && (
                <p className="text-[11px] text-zinc-500 mt-1 line-clamp-2">{preview.description}</p>
              )}
              <p className="text-[11px] text-zinc-500 mt-1">
                {preview.items.filter((i) => i.inCatalog).length} موجود في الكتالوج ·{' '}
                {preview.items.filter((i) => !i.inCatalog).length} غير موجود (لن يُضاف)
                {preview.total > preview.items.length && ` (المعروض أول ${preview.items.length})`}
              </p>
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 mt-3 max-h-72 overflow-y-auto">
                {preview.items.map((item) => (
                  <div
                    key={`${item.mediaType}-${item.tmdbId}`}
                    className="text-[10px]"
                    title={item.title}
                  >
                    <div className="relative aspect-[2/3] bg-zinc-900 rounded-md overflow-hidden">
                      {}
                      {item.poster && (
                        <img src={item.poster} alt="" className="w-full h-full object-cover" />
                      )}
                      <span
                        className={`absolute bottom-0 inset-x-0 text-center py-0.5 font-bold ${
                          item.inCatalog ? 'bg-emerald-600/80' : 'bg-amber-600/80'
                        }`}
                      >
                        {item.inCatalog ? 'موجود' : 'جديد'}
                      </span>
                    </div>
                    <p className="truncate mt-1 text-zinc-400">
                      {item.title} {item.year ? `(${item.year})` : ''}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {source === 'discover' && (
        <div className="form-grid">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as 'movie' | 'tv')}
            className={inputCls}
          >
            <option value="movie">أفلام</option>
            <option value="tv">مسلسلات</option>
          </select>
          <input
            value={year}
            onChange={(e) => setYear(e.target.value)}
            placeholder="السنة 2024"
            className={`${inputCls} w-28`}
            dir="ltr"
          />
          <input
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            placeholder="لغة: ar / tr / en"
            className={`${inputCls} w-32`}
            dir="ltr"
          />
          <input
            value={genres}
            onChange={(e) => setGenres(e.target.value)}
            placeholder="أرقام تصنيفات: 18,35"
            className={`${inputCls} w-40`}
            dir="ltr"
          />
          <input
            value={keywords}
            onChange={(e) => setKeywords(e.target.value)}
            placeholder="أرقام كلمات مفتاحية"
            className={`${inputCls} w-40`}
            dir="ltr"
          />
          <input
            value={minVotes}
            onChange={(e) => setMinVotes(e.target.value)}
            placeholder="أقل عدد أصوات"
            className={`${inputCls} w-32`}
            dir="ltr"
          />
          <input
            value={minRating}
            onChange={(e) => setMinRating(e.target.value)}
            placeholder="أقل تقييم 7.5"
            className={`${inputCls} w-32`}
            dir="ltr"
          />
        </div>
      )}

      <button
        className={primaryCls}
        disabled={busy || (source === 'imdb' && imdbIds.length === 0)}
        onClick={submit}
      >
        {busy ? <Loader2 size={12} className="animate-spin inline" /> : submitLabel}
      </button>
    </div>
  );
}

// The last import's list titles that are not in the app - a note only, nothing was imported.
function MissingTitles({ titles }: { titles: HomeSectionMissingTitle[] }) {
  const [open, setOpen] = useState(false);
  const unpublished = titles.filter((t) => t.reason === 'unpublished').length;
  return (
    <div className="mt-2 rounded-lg border border-amber-900/60 bg-amber-950/20 p-2">
      <button
        onClick={() => setOpen((v) => !v)}
        className="text-amber-300 text-[11px] font-bold flex items-center gap-1"
      >
        {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
        {titles.length} من القائمة غير موجود في التطبيق (لم يُضف)
        {unpublished > 0 && ` · منها ${unpublished} موجودة لكن غير منشورة`}
      </button>
      {open && (
        <ol className="mt-2 grid sm:grid-cols-2 gap-x-4 gap-y-0.5 text-[11px] text-zinc-300 list-decimal pr-5">
          {titles.map((t, i) => (
            <li key={`${t.imdbId ?? t.tmdbId ?? i}`}>
              {t.title ?? t.imdbId ?? t.tmdbId}
              {t.year ? ` (${t.year})` : ''}
              {t.type && (
                <span className="text-zinc-500"> · {t.type === 'movie' ? 'فيلم' : 'مسلسل'}</span>
              )}
              {t.reason === 'unpublished' && <span className="text-amber-400"> · غير منشور</span>}
              {t.imdbId && (
                <a
                  href={`https://www.imdb.com/title/${t.imdbId}/`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sky-400 ms-1"
                  dir="ltr"
                >
                  IMDb
                </a>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// A TMDB poster URL at thumbnail size (stored ones are w500 / original).
function thumb(url: string | null | undefined): string | null {
  return url ? url.replace(/\/t\/p\/[^/]+\//, '/t/p/w92/') : null;
}

type SearchHit = (AdminMovieSummaryDto | AdminShowSummaryDto) & { kindTag: 'movie' | 'show' };

// A custom row's whole editor behind one button: its titles as a poster grid in the row's order.
// One search box filters the row's own titles; when the row has no match it searches the library
// (films and series) right under it, so the title can be added (or an IMDb link pasted). Titles
// are moved by dragging a poster onto another, with the arrows, or by typing a new position;
// each poster also opens the title's page, changes its pictures, or removes it. Saved at once.
function SectionItems({ section, onChanged }: { section: HomeSectionDto; onChanged: () => void }) {
  const [items, setItems] = useState<HomeSectionItemDto[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [atTop, setAtTop] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [picking, setPicking] = useState<ArtworkTarget | null>(null);
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const needle = normalizeForSearch(query);
  const imdbId = query.match(/tt\d{6,10}/)?.[0] ?? null;
  const shown = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !onlyMissing || !item.available)
    .filter(
      ({ item }) =>
        !needle ||
        imdbId != null ||
        normalizeForSearch(item.title).includes(needle) ||
        String(item.year ?? '') === needle,
    );
  const filtering = needle.length > 0 && imdbId == null;

  function load() {
    adminService
      .homeSectionItems(section.id)
      .then((list) => {
        setItems(list);
        setLoaded(true);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'تعذّر التحميل.'));
  }
  useEffect(load, [section.id, section.itemCount]);

  // The library search follows the box as it is typed (a short pause first).
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2 || imdbId) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const q = { search: text, limit: 12, status: 'PUBLISHED' as const };
        const [movies, shows] = await Promise.all([
          adminService.listMovies(q),
          adminService.listShows(q),
        ]);
        if (cancelled) return;
        setResults([
          ...movies.items.map((m) => ({ ...m, kindTag: 'movie' as const })),
          ...shows.items.map((sh) => ({ ...sh, kindTag: 'show' as const })),
        ]);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'فشل البحث.');
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, imdbId]);

  function flash(text: string) {
    setNote(text);
    setTimeout(() => setNote((current) => (current === text ? null : current)), 2500);
  }

  // Shows the new order straight away and saves it; on failure the server's order comes back.
  function saveOrder(next: HomeSectionItemDto[]) {
    setItems(next);
    setError(null);
    adminService
      .reorderHomeSectionItems(
        section.id,
        next.map((item) => item.itemId),
      )
      .then(() => flash('تم حفظ الترتيب.'))
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'تعذّر حفظ الترتيب.');
        load();
      });
  }

  function moveTo(from: number, to: number) {
    const target = Math.max(0, Math.min(items.length - 1, to));
    if (from === target) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(target, 0, moved!);
    saveOrder(next);
  }

  function quickSort(kind: 'rating' | 'newest' | 'oldest' | 'title' | 'reverse') {
    const next = [...items];
    if (kind === 'reverse') next.reverse();
    else if (kind === 'title') next.sort((a, b) => a.title.localeCompare(b.title, 'ar'));
    else {
      const key = (item: HomeSectionItemDto) => (kind === 'rating' ? item.rating : item.year);
      const dir = kind === 'oldest' ? -1 : 1;
      next.sort((a, b) => {
        const x = key(a);
        const y = key(b);
        if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
        return dir * (y - x);
      });
    }
    saveOrder(next);
  }

  async function add(body: { movieId?: string; showId?: string; imdb?: string }, title?: string) {
    setAdding(true);
    setError(null);
    try {
      await adminService.addHomeSectionItem(section.id, { ...body, atTop });
      load();
      onChanged();
      flash(`${title ? `"${title}" ` : ''}أُضيف في ${atTop ? 'بداية' : 'نهاية'} القسم.`);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشلت الإضافة.');
      return false;
    } finally {
      setAdding(false);
    }
  }

  async function remove(item: HomeSectionItemDto) {
    if (!confirm(`حذف "${item.title}" من القسم؟`)) return;
    setItems((current) => current.filter((x) => x.itemId !== item.itemId));
    try {
      await adminService.removeHomeSectionItem(section.id, item.itemId);
      onChanged();
      flash(`حُذف "${item.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل الحذف.');
      load();
    }
  }

  const missing = items.filter((item) => !item.available);

  // Every title the sources don't have, out of the row in one go (asked once).
  async function removeMissing() {
    if (missing.length === 0) return;
    if (!confirm(`حذف ${missing.length} غير متوفر في المصادر من هذا الصف؟`)) return;
    setBulkBusy(true);
    setError(null);
    try {
      for (const item of missing) await adminService.removeHomeSectionItem(section.id, item.itemId);
      flash(`حُذف ${missing.length} غير متوفر.`);
      setOnlyMissing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل الحذف.');
    } finally {
      setBulkBusy(false);
      load();
      onChanged();
    }
  }

  // After testing a title in the app: mark it as playable (or back to not available).
  async function setPlayable(item: HomeSectionItemDto, value: boolean) {
    setError(null);
    try {
      const patch = { hasSourceMatch: value };
      if (item.type === 'movie') await adminService.updateMovie(item.id, patch);
      else await adminService.updateShow(item.id, patch);
      setItems((list) =>
        list.map((x) =>
          x.itemId === item.itemId ? { ...x, hasSourceMatch: value, available: value } : x,
        ),
      );
      flash(value ? `"${item.title}" عُلّم كمتوفر.` : `"${item.title}" عُلّم كغير متوفر.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل الحفظ.');
    }
  }

  const inSection = new Set(items.map((item) => `${item.type}:${item.id}`));
  const libraryHits = results.filter((r) => !inSection.has(`${r.kindTag}:${r.id}`));
  const iconBtn =
    'flex items-center justify-center w-7 h-8 rounded-lg hover:bg-zinc-700 text-zinc-300 hover:text-white disabled:opacity-20 disabled:hover:bg-transparent';

  return (
    <div className="mt-3 border-t border-zinc-800 pt-3 space-y-3">
      {/* The one search box */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 basis-full sm:basis-0">
          <Search
            size={14}
            className="absolute top-1/2 -translate-y-1/2 start-3 text-zinc-500 pointer-events-none"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث لإضافة فيلم أو مسلسل (اسم أو رابط IMDb)"
            className="field w-full ps-9 pe-16"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="absolute top-1/2 -translate-y-1/2 end-2 px-2 py-0.5 rounded text-[11px] text-zinc-400 hover:text-white hover:bg-zinc-800"
            >
              مسح
            </button>
          )}
        </div>
        <label className="text-[11px] text-zinc-400 flex items-center gap-1.5">
          <input type="checkbox" checked={atTop} onChange={(e) => setAtTop(e.target.checked)} />
          الإضافة في البداية
        </label>
      </div>

      {imdbId && (
        <div className="flex items-center gap-2 text-xs">
          <span className="text-zinc-400">رابط IMDb: {imdbId}</span>
          <button
            className={btnCls}
            disabled={adding}
            onClick={() => void add({ imdb: imdbId }).then((ok) => ok && setQuery(''))}
          >
            {adding ? (
              <Loader2 size={12} className="animate-spin inline" />
            ) : (
              <Plus size={12} className="inline" />
            )}{' '}
            إضافة إلى القسم
          </button>
          <span className="text-zinc-600">(يُضاف إن كان موجوداً في التطبيق)</span>
        </div>
      )}

      {error && <p className="text-xs text-red-400">{error}</p>}
      {note && <p className="text-xs text-emerald-400">{note}</p>}

      {/* Titles the sources don't have - hidden in the app while "available titles only" is on */}
      {loaded && missing.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-red-900/60 bg-red-950/30 px-3 py-2 text-xs">
          <span className="font-bold text-red-300">
            {missing.length} من {items.length} غير متوفر في المصادر
          </span>
          <span className="text-zinc-400">
            (لا يظهر في التطبيق عند تفعيل &quot;عرض المتوفر فقط&quot;) - احذفه، أو أضف له رابطاً من
            صفحته، أو علّمه كمتوفر بعد تجربته
          </span>
          <div className="flex gap-2 ms-auto">
            <button
              className={`${btnCls} ${onlyMissing ? 'bg-white text-black hover:bg-zinc-200' : ''}`}
              onClick={() => setOnlyMissing((v) => !v)}
            >
              {onlyMissing ? 'عرض الكل' : 'عرض غير المتوفرة فقط'}
            </button>
            <button
              className={`${btnCls} border-red-800 text-red-300 hover:bg-red-950`}
              disabled={bulkBusy}
              onClick={() => void removeMissing()}
            >
              {bulkBusy ? (
                <Loader2 size={12} className="animate-spin inline" />
              ) : (
                <Trash2 size={12} className="inline" />
              )}{' '}
              حذف كل غير المتوفرة
            </button>
          </div>
        </div>
      )}

      {/* From the library - only titles not already in the row */}
      {filtering && (searching || libraryHits.length > 0 || shown.length === 0) && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
          <div className="flex items-center gap-2 text-xs mb-2">
            <span className="font-bold">
              {shown.length === 0
                ? 'غير موجود في الصف - من التطبيق:'
                : 'من التطبيق (غير موجود في الصف):'}
            </span>
            {searching && <Loader2 size={12} className="animate-spin text-zinc-500" />}
          </div>
          {!searching && libraryHits.length === 0 && (
            <p className="text-[11px] text-zinc-500">
              لا يوجد في التطبيق فيلم أو مسلسل بهذا الاسم.
            </p>
          )}
          {libraryHits.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
              {libraryHits.map((r) => {
                const poster = thumb((r as { poster?: string | null }).poster);
                const year = r.releaseDate ? new Date(r.releaseDate).getUTCFullYear() : null;
                const title = r.titleAr || r.title;
                return (
                  <button
                    key={`${r.kindTag}:${r.id}`}
                    disabled={adding}
                    onClick={() =>
                      void add(r.kindTag === 'movie' ? { movieId: r.id } : { showId: r.id }, title)
                    }
                    className="group text-start rounded-lg p-1 text-[11px] hover:bg-zinc-800"
                    title="إضافة إلى القسم"
                  >
                    <div className="relative aspect-[2/3] bg-zinc-800 rounded-md mb-1 overflow-hidden">
                      {poster && <img src={poster} alt="" className="w-full h-full object-cover" />}
                      <span className="absolute inset-0 flex items-center justify-center bg-black/60 opacity-0 group-hover:opacity-100 transition">
                        <span className="flex items-center gap-1 px-2 py-1 rounded-full bg-white text-black font-bold">
                          <Plus size={12} /> إضافة
                        </span>
                      </span>
                    </div>
                    <div className="truncate font-bold">{title}</div>
                    <div className="text-zinc-500">
                      {r.kindTag === 'movie' ? 'فيلم' : 'مسلسل'}
                      {year ? ` · ${year}` : ''}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Quick sorts */}
      {items.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-zinc-500">ترتيب سريع:</span>
          {(
            [
              ['rating', 'الأعلى تقييماً'],
              ['newest', 'الأحدث سنة'],
              ['oldest', 'الأقدم سنة'],
              ['title', 'أبجدياً'],
              ['reverse', 'عكس الترتيب'],
            ] as const
          ).map(([kind, label]) => (
            <button
              key={kind}
              onClick={() => quickSort(kind)}
              className="px-2 py-1 rounded-md border border-zinc-800 hover:bg-zinc-800"
            >
              {label}
            </button>
          ))}
          <span className="text-zinc-500 ms-auto">
            {filtering ? `${shown.length} من ${items.length}` : `العدد ${items.length}`} · اسحب
            البوستر فوق بوستر آخر لنقله إلى مكانه · أول {section.maxItems} تظهر في الصف
          </span>
        </div>
      )}

      {/* The row itself, in order */}
      {!loaded && (
        <div className="flex justify-center py-6 text-zinc-500">
          <Loader2 size={18} className="animate-spin" />
        </div>
      )}
      {loaded && items.length === 0 && (
        <p className="text-xs text-zinc-500">الصف فارغ - ابحث في الأعلى لإضافة أفلام أو مسلسلات.</p>
      )}
      {shown.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2 md:max-h-[44rem] md:overflow-y-auto p-1">
          {shown.map(({ item, index }) => {
            const poster = tmdbSize(item.poster, 'w185');
            const hidden = item.status && item.status !== 'PUBLISHED';
            const dragging = dragIndex === index;
            const over = overIndex === index && dragIndex != null && dragIndex !== index;
            return (
              <div
                key={item.itemId}
                draggable
                onDragStart={(e) => {
                  setDragIndex(index);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (overIndex !== index) setOverIndex(index);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragIndex != null) moveTo(dragIndex, index);
                  setDragIndex(null);
                  setOverIndex(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setOverIndex(null);
                }}
                className={`group rounded-xl p-1.5 md:cursor-grab transition ${
                  dragging
                    ? 'opacity-30'
                    : over
                      ? 'bg-zinc-700 ring-2 ring-white'
                      : 'hover:bg-zinc-900'
                }`}
              >
                <div
                  className={`relative aspect-[2/3] rounded-lg overflow-hidden bg-zinc-800 ${
                    index >= section.maxItems ? 'opacity-60' : ''
                  }`}
                >
                  {poster ? (
                    <img
                      src={poster}
                      alt=""
                      loading="lazy"
                      draggable={false}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-zinc-600">
                      <ImageIcon size={22} />
                    </div>
                  )}
                  {hidden ? (
                    <span className="absolute bottom-0 inset-x-0 bg-amber-500/90 text-black text-[10px] font-bold text-center py-0.5">
                      لن يظهر: {statusLabel(item.status)}
                    </span>
                  ) : (
                    !item.available && (
                      <span className="absolute bottom-0 inset-x-0 bg-red-600/90 text-white text-[10px] font-bold text-center py-0.5">
                        غير متوفر في المصادر
                      </span>
                    )
                  )}
                  {/* Actions on hover */}
                  <div className="hover-reveal absolute top-1 end-1 flex flex-col gap-1">
                    <a
                      href={titleHref(item)}
                      target="_blank"
                      rel="noreferrer"
                      title="فتح صفحته"
                      className="p-2 rounded-full bg-black/75 hover:bg-white hover:text-black"
                    >
                      <ExternalLink size={12} />
                    </a>
                    <button
                      onClick={() =>
                        setPicking({
                          id: item.id,
                          type: item.type,
                          title: item.title,
                          poster: item.poster,
                        })
                      }
                      title="تغيير البوستر"
                      className="p-2 rounded-full bg-black/75 hover:bg-white hover:text-black"
                    >
                      <ImageIcon size={12} />
                    </button>
                    <button
                      onClick={() => void setPlayable(item, !item.available)}
                      title={
                        item.available
                          ? 'تعليم كغير متوفر'
                          : 'تعليم كمتوفر (بعد تجربة تشغيله في التطبيق)'
                      }
                      className={`p-2 rounded-full bg-black/75 ${
                        item.available
                          ? 'hover:bg-zinc-200 hover:text-black'
                          : 'hover:bg-emerald-500'
                      }`}
                    >
                      {item.available ? <X size={12} /> : <Check size={12} />}
                    </button>
                    <button
                      onClick={() => void remove(item)}
                      title="حذف من القسم"
                      className="p-2 rounded-full bg-black/75 hover:bg-red-500"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
                <p className="mt-1.5 text-[11px] font-bold truncate" title={item.title}>
                  {item.title}
                </p>
                <p className="text-[10px] text-zinc-500 truncate">
                  {item.type === 'movie' ? 'فيلم' : 'مسلسل'}
                  {item.year ? ` · ${item.year}` : ''}
                  {item.rating != null ? ` · ★ ${item.rating.toFixed(1)}` : ''}
                </p>
                {/* Position: type a number, or step it */}
                <div className="mt-1 flex items-center justify-between gap-0.5">
                  <button
                    onClick={() => moveTo(index, 0)}
                    disabled={index === 0}
                    title="إلى البداية"
                    className={iconBtn}
                  >
                    <ChevronsRight size={13} />
                  </button>
                  <button
                    onClick={() => moveTo(index, index - 1)}
                    disabled={index === 0}
                    title="مكان واحد للأمام"
                    className={iconBtn}
                  >
                    <ArrowRight size={13} />
                  </button>
                  <input
                    key={`${item.itemId}:${index}`}
                    defaultValue={index + 1}
                    onBlur={(e) => {
                      const to = Number(e.target.value);
                      if (Number.isInteger(to) && to >= 1) moveTo(index, to - 1);
                      else e.target.value = String(index + 1);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    }}
                    title="المكان في القسم - اكتب رقماً جديداً ثم Enter"
                    className="w-9 h-8 rounded-lg bg-black border border-zinc-800 text-center text-[11px] font-bold"
                    dir="ltr"
                  />
                  <button
                    onClick={() => moveTo(index, index + 1)}
                    disabled={index === items.length - 1}
                    title="مكان واحد للخلف"
                    className={iconBtn}
                  >
                    <ArrowLeft size={13} />
                  </button>
                  <button
                    onClick={() => moveTo(index, items.length - 1)}
                    disabled={index === items.length - 1}
                    title="إلى النهاية"
                    className={iconBtn}
                  >
                    <ChevronsLeft size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {picking && (
        <TitleArtworkPicker
          target={picking}
          onPosterChanged={(url) =>
            setItems((list) =>
              list.map((i) =>
                i.id === picking.id && i.type === picking.type ? { ...i, poster: url } : i,
              ),
            )
          }
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  );
}

// The three ways to add a row, one at a time.
function AddSection({
  busy,
  run,
}: {
  busy: boolean;
  run: (action: () => Promise<void>, done?: string) => Promise<boolean>;
}) {
  const [mode, setMode] = useState<'smart' | 'manual' | 'builtin'>('smart');
  const [titleAr, setTitleAr] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [fill, setFill] = useState<'empty' | 'list'>('empty');
  const named = titleAr.trim() !== '' && titleEn.trim() !== '';

  function createCustom(spec?: HomeSectionImportSpec) {
    void run(
      async () => {
        const section = await adminService.createHomeSection({
          kind: 'CUSTOM',
          titleAr: titleAr.trim(),
          titleEn: titleEn.trim(),
        });
        if (spec) await adminService.importHomeSection(section.id, spec);
      },
      spec ? 'أُضيف الصف وبدأت تعبئته.' : 'أُضيف الصف. افتح «المحتوى» لتعبئته.',
    );
  }

  return (
    <section className="card p-4 mb-5 space-y-4">
      <Tabs
        value={mode}
        onChange={setMode}
        options={[
          ['smart', 'ذكي'],
          ['manual', 'قائمة يدوية'],
          ['builtin', 'جاهز'],
        ]}
      />
      {mode === 'smart' && (
        <SmartSectionForm
          busy={busy}
          onCreate={(input) =>
            void run(async () => {
              await adminService.createHomeSection({ kind: 'RULE', ...input });
            }, 'أُضيف الصف الذكي.')
          }
        />
      )}
      {mode === 'manual' && (
        <div className="space-y-3">
          <div className="grid sm:grid-cols-3 gap-2">
            <input
              value={titleAr}
              onChange={(e) => setTitleAr(e.target.value)}
              placeholder="الاسم بالعربية"
              className={inputCls}
            />
            <input
              value={titleEn}
              onChange={(e) => setTitleEn(e.target.value)}
              placeholder="Name in English"
              className={inputCls}
              dir="ltr"
            />
            <select
              value={fill}
              onChange={(e) => setFill(e.target.value as 'empty' | 'list')}
              className={inputCls}
            >
              <option value="empty">فارغ، أختار محتواه بنفسي</option>
              <option value="list">تعبئته من قائمة TMDB أو IMDb</option>
            </select>
          </div>
          {!named && (
            <p className="text-[11px] text-zinc-500">اكتب الاسم بالعربية والإنجليزية أولاً.</p>
          )}
          {fill === 'list' ? (
            <ImportForm
              busy={busy || !named}
              submitLabel="إضافة الصف وتعبئته"
              onSubmit={createCustom}
              onListName={(name) => setTitleEn((current) => current || name)}
            />
          ) : (
            <button className={primaryCls} disabled={busy || !named} onClick={() => createCustom()}>
              إضافة الصف
            </button>
          )}
        </div>
      )}
      {mode === 'builtin' && (
        <div className="flex flex-wrap gap-2">
          {(
            Object.keys(BUILTIN_DEFAULTS) as Array<Exclude<HomeSectionKind, 'CUSTOM' | 'RULE'>>
          ).map((kind) => (
            <button
              key={kind}
              className={btnCls}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const d = BUILTIN_DEFAULTS[kind];
                  await adminService.createHomeSection({ kind, titleAr: d.ar, titleEn: d.en });
                }, 'أُضيف الصف.')
              }
            >
              <Plus size={14} /> {BUILTIN_DEFAULTS[kind].ar}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

// One row of the app's Home: its place, names, what it holds, and its settings.
function SectionCard({
  section,
  index,
  count,
  topTen,
  busy,
  run,
  onMove,
  onReload,
}: {
  section: HomeSectionDto;
  index: number;
  count: number;
  topTen: boolean;
  busy: boolean;
  run: (action: () => Promise<void>, done?: string) => Promise<boolean>;
  onMove: (delta: number) => void;
  onReload: () => void;
}) {
  const [open, setOpen] = useState<'titles' | 'settings' | null>(null);
  const [titleAr, setTitleAr] = useState(section.titleAr);
  const [titleEn, setTitleEn] = useState(section.titleEn);
  const [maxItems, setMaxItems] = useState(String(section.maxItems));
  const custom = section.kind === 'CUSTOM';
  const max = Math.min(100, Math.max(1, Number(maxItems) || section.maxItems));
  const changed =
    titleAr.trim() !== section.titleAr ||
    titleEn.trim() !== section.titleEn ||
    max !== section.maxItems;

  const summary = [
    topTen ? null : KIND_LABEL[section.kind],
    custom ? (topTen ? `${Math.min(10, section.itemCount)} من 10` : `${section.itemCount}`) : null,
    section.rule
      ? `${MEDIA_LABEL[section.rule.media].ar} ${
          section.rule.language ? languageLabel(section.rule.language) : ''
        } · ${SORT_LABEL[section.rule.sort]}${
          section.rule.genre ? ` · ${genreLabel(section.rule.genre)}` : ''
        }`
      : null,
    section.isVisible ? null : 'مخفي',
  ].filter(Boolean);

  return (
    <div className={`card p-3 md:p-4 ${section.isVisible ? '' : 'border-dashed'}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
        <div className="flex flex-col">
          <button
            type="button"
            aria-label="تحريك للأعلى"
            disabled={index === 0 || busy}
            onClick={() => onMove(-1)}
            className="flex items-center justify-center w-9 h-7 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-20"
          >
            <ArrowUp size={16} />
          </button>
          <button
            type="button"
            aria-label="تحريك للأسفل"
            disabled={index === count - 1 || busy}
            onClick={() => onMove(1)}
            className="flex items-center justify-center w-9 h-7 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-20"
          >
            <ArrowDown size={16} />
          </button>
        </div>
        <div className={`flex-1 min-w-[9rem] ${section.isVisible ? '' : 'opacity-50'}`}>
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-sm truncate">{section.titleAr}</h3>
            {topTen && <span className="badge bg-white text-black">أفضل 10</span>}
          </div>
          <p className="text-xs text-zinc-500 mt-0.5 truncate">{summary.join(' · ')}</p>
        </div>
        <div className="flex items-center gap-1 w-full sm:w-auto">
          <button
            type="button"
            className={`flex-1 sm:flex-none ${open === 'titles' ? primaryCls : btnCls}`}
            onClick={() => setOpen(open === 'titles' ? null : 'titles')}
          >
            <LayoutGrid size={14} /> المحتوى
          </button>
          <button
            type="button"
            className={`flex-1 sm:flex-none ${open === 'settings' ? primaryCls : btnCls}`}
            onClick={() => setOpen(open === 'settings' ? null : 'settings')}
          >
            <Settings2 size={14} /> تعديل
          </button>
          <button
            type="button"
            className="icon-btn"
            title={section.isVisible ? 'إخفاء من التطبيق' : 'إظهار في التطبيق'}
            aria-label={section.isVisible ? 'إخفاء من التطبيق' : 'إظهار في التطبيق'}
            disabled={busy}
            onClick={() =>
              void run(
                () => adminService.updateHomeSection(section.id, { isVisible: !section.isVisible }),
                section.isVisible ? 'أُخفي الصف.' : 'ظهر الصف في التطبيق.',
              )
            }
          >
            {section.isVisible ? <Eye size={16} /> : <EyeOff size={16} />}
          </button>
        </div>
      </div>

      {section.importStatus === 'IMPORTING' && (
        <div className="mt-3 text-xs text-zinc-400">
          <div className="flex items-center gap-2 mb-1.5">
            <Loader2 size={12} className="animate-spin" />
            جارٍ التعبئة {section.importDone} من {section.importTotal || '...'}
          </div>
          <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-white rounded-full"
              style={{
                width: `${section.importTotal ? Math.round((section.importDone / section.importTotal) * 100) : 0}%`,
              }}
            />
          </div>
        </div>
      )}
      {section.importStatus === 'FAILED' && (
        <p className="mt-3 text-xs text-red-400">فشلت التعبئة: {section.importError}</p>
      )}

      {open === 'settings' && (
        <div className="mt-3 border-t border-zinc-800/80 pt-4 space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block text-xs text-zinc-500 space-y-1.5">
              <span>الاسم بالعربية</span>
              <input
                value={titleAr}
                onChange={(e) => setTitleAr(e.target.value)}
                className={`${inputCls} w-full`}
              />
            </label>
            <label className="block text-xs text-zinc-500 space-y-1.5">
              <span>الاسم بالإنجليزية</span>
              <input
                value={titleEn}
                onChange={(e) => setTitleEn(e.target.value)}
                className={`${inputCls} w-full`}
                dir="ltr"
              />
            </label>
            {!topTen && (custom || section.kind === 'RULE') && (
              <label className="block text-xs text-zinc-500 space-y-1.5">
                <span>أقصى عدد في الصف (1 إلى 100)</span>
                <input
                  value={maxItems}
                  inputMode="numeric"
                  onChange={(e) => setMaxItems(e.target.value)}
                  className={`${inputCls} w-full`}
                  dir="ltr"
                />
              </label>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primaryCls}
              disabled={busy || !changed || !titleAr.trim() || !titleEn.trim()}
              onClick={() =>
                void run(
                  () =>
                    adminService.updateHomeSection(section.id, {
                      titleAr: titleAr.trim(),
                      titleEn: titleEn.trim(),
                      maxItems: max,
                    }),
                  'تم الحفظ.',
                )
              }
            >
              حفظ
            </button>
            <button
              type="button"
              className="btn-danger ms-auto"
              disabled={busy}
              onClick={() =>
                confirm(
                  topTen
                    ? 'العودة إلى القائمة التلقائية؟ ستُحذف قائمتك الحالية ويعرض التطبيق الأفلام العشرة الأكثر شعبية.'
                    : `حذف الصف «${section.titleAr}» من التطبيق؟`,
                ) && void run(() => adminService.deleteHomeSection(section.id), 'تم.')
              }
            >
              {topTen ? <Undo2 size={14} /> : <Trash2 size={14} />}
              {topTen ? 'العودة إلى التلقائي' : 'حذف الصف'}
            </button>
          </div>
          {custom && (
            <details className="rounded-xl border border-zinc-800 p-3">
              <summary className="cursor-pointer text-xs font-bold">
                استبدال المحتوى بقائمة من TMDB أو IMDb
              </summary>
              <p className="text-[11px] text-zinc-500 leading-5 my-3">
                يُستبدل محتوى الصف كاملاً. ما ليس في التطبيق لا يُضاف، بل يُذكر تحت الصف.
              </p>
              <ImportForm
                busy={busy}
                submitLabel="استبدال"
                onSubmit={(spec) =>
                  void run(
                    () => adminService.importHomeSection(section.id, spec),
                    'بدأت التعبئة.',
                  ).then((ok) => ok && setOpen(null))
                }
              />
            </details>
          )}
          {section.importStatus === 'DONE' && (section.importMissingTitles?.length ?? 0) > 0 && (
            <MissingTitles titles={section.importMissingTitles!} />
          )}
        </div>
      )}

      {open === 'titles' &&
        (custom ? (
          <SectionItems section={section} onChanged={onReload} />
        ) : (
          <SectionTitles sectionId={section.id} maxItems={section.maxItems} />
        ))}
    </div>
  );
}

export default function HomeSectionsPage() {
  const { isLoading, user } = useAuth();
  const [sections, setSections] = useState<HomeSectionDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [heroSectionId, setHeroSectionId] = useState<string | null>(null);
  // undefined: not known (yet), so nothing is claimed about the Top 10 row.
  const [topTenId, setTopTenId] = useState<string | null | undefined>(undefined);

  async function load() {
    try {
      const [list, hero, topTen] = await Promise.all([
        adminService.homeSections(),
        adminService.heroSection(),
        adminService.topTenSection().catch(() => null),
      ]);
      setSections(list);
      setHeroSectionId(hero.sectionId);
      setTopTenId(topTen ? topTen.sectionId : undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل الصفوف.');
    }
  }
  useEffect(() => {
    if (user) void load();
  }, [user]);

  const importing = !!sections?.some((s) => s.importStatus === 'IMPORTING');
  useEffect(() => {
    if (!importing) return;
    const timer = setInterval(() => void load(), 4000);
    return () => clearInterval(timer);
  }, [importing]);

  async function run(action: () => Promise<void>, done?: string): Promise<boolean> {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await action();
      await load();
      if (done) setMessage(done);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشلت العملية.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  function move(index: number, delta: number) {
    if (!sections) return;
    const target = index + delta;
    if (target < 0 || target >= sections.length) return;
    const next = [...sections];
    [next[index], next[target]] = [next[target]!, next[index]!];
    setSections(next);
    void run(() => adminService.reorderHomeSections(next.map((s) => s.id)));
  }

  if (isLoading || !user) return null;
  const automaticTopTen =
    topTenId === null && !!sections?.length && !sections.some((s) => s.kind === 'POPULAR');

  return (
    <AdminLayout>
      <PageHeader
        title="واجهة التطبيق"
        text="السلايدر والصفوف بالترتيب الذي تظهر به على التلفاز. تصل التغييرات خلال نحو 5 دقائق."
      >
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className={adding ? btnCls : primaryCls}
        >
          {adding ? <X size={15} /> : <Plus size={15} />}
          {adding ? 'إغلاق' : 'إضافة صف'}
        </button>
      </PageHeader>

      {adding && (
        <AddSection
          busy={busy}
          run={async (action, done) => {
            const ok = await run(action, done);
            if (ok) setAdding(false);
            return ok;
          }}
        />
      )}

      {sections && (
        <section className="card p-4 mb-5 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[12rem]">
            <h2 className="text-sm font-black">السلايدر</h2>
            <p className="text-xs text-zinc-500 mt-1 leading-5">
              يعرض أول 10 متوفرة من الصف الذي تختاره، حتى لو كان الصف مخفياً.
            </p>
          </div>
          <select
            aria-label="مصدر السلايدر"
            value={heroSectionId ?? ''}
            disabled={busy}
            onChange={(e) =>
              void run(
                () => adminService.setHeroSection(e.target.value || null),
                'تم حفظ مصدر السلايدر.',
              )
            }
            className={`${inputCls} w-full sm:w-72`}
          >
            <option value="">الاختيار اليدوي، وإلا الأحدث</option>
            {sections
              .filter((s) => s.kind === 'CUSTOM' || s.kind === 'RULE')
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.titleAr}
                  {s.isVisible ? '' : ' (مخفي)'}
                </option>
              ))}
          </select>
          {!heroSectionId && (
            <Link href="/banner" className={`${btnCls} w-full sm:w-auto`}>
              الاختيار اليدوي
            </Link>
          )}
        </section>
      )}

      {automaticTopTen && (
        <section className="card p-4 mb-5 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[12rem]">
            <h2 className="text-sm font-black">أفضل 10 أفلام</h2>
            <p className="text-xs text-zinc-500 mt-1 leading-5">
              تلقائي الآن: الأكثر شعبية. خصّصه لتختار أفلامه وترتيبها واسمه ومكانه.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await adminService.customizeTopTen();
              }, 'أصبح «أفضل 10» قابلاً للتعديل. ستجده بين الصفوف.')
            }
            className={`${primaryCls} w-full sm:w-auto`}
          >
            تخصيص
          </button>
        </section>
      )}

      <div className="space-y-2.5">
        {!sections && !error && (
          <div className="flex justify-center py-20 text-zinc-500">
            <Loader2 size={22} className="animate-spin" />
          </div>
        )}
        {sections?.map((section, index) => (
          <SectionCard
            // A saved name or size starts the card's form over from the saved values.
            key={`${section.id}:${section.titleAr}:${section.titleEn}:${section.maxItems}`}
            section={section}
            index={index}
            count={sections.length}
            topTen={section.id === topTenId}
            busy={busy}
            run={run}
            onMove={(delta) => move(index, delta)}
            onReload={() => void load()}
          />
        ))}
        {sections?.length === 0 && (
          <div className="card p-10 text-center text-sm text-zinc-500">
            لا توجد صفوف بعد، فيعرض التطبيق صفوفه الأربعة الأساسية. أضف صفاً لتبدأ التحكم.
          </div>
        )}
      </div>

      <Notice
        error={error}
        message={message}
        busy={busy}
        onClose={() => {
          setError(null);
          setMessage(null);
        }}
      />
    </AdminLayout>
  );
}
