import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, Clapperboard, Film, Tv, Users } from 'lucide-react';
import { AdminLayout } from '../components/Sidebar';
import { Notice, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { adminService } from '../services/adminService';
import type { DashboardStatisticsDto } from '../lib/types';

const number = (value: number) => value.toLocaleString('en');

// Lists worth a look: each opens the films or series list already filtered to them.
const CHECKS = [
  { text: 'أفلام غير متوفرة في المصادر', href: '/movies?sourceMatch=no-match', kind: 'movie' },
  { text: 'مسلسلات غير متوفرة في المصادر', href: '/shows?sourceMatch=no-match', kind: 'show' },
  { text: 'أفلام بدون اسم عربي', href: '/movies?contentGap=no-arabic-title', kind: 'movie' },
  { text: 'مسلسلات بدون اسم عربي', href: '/shows?contentGap=no-arabic-title', kind: 'show' },
  { text: 'أفلام بدون شعار أو صورة أفقية', href: '/movies?contentGap=no-artwork', kind: 'movie' },
  {
    text: 'مسلسلات بدون شعار أو صورة أفقية',
    href: '/shows?contentGap=no-artwork',
    kind: 'show',
  },
] as const;

const SHORTCUTS = [
  { href: '/home-sections', title: 'ترتيب واجهة التطبيق', text: 'السلايدر والصفوف وأفضل 10' },
  { href: '/source-import', title: 'إضافة من المصادر', text: 'ما يوجد في سينمانا وسي وليس هنا' },
  { href: '/jobs', title: 'تحديث الحلقات الآن', text: 'الحلقات والمواسم والإصدارات الجديدة' },
];

export default function DashboardPage() {
  const { isLoading, user } = useAuth();
  const [stats, setStats] = useState<DashboardStatisticsDto | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [database, setDatabase] = useState<{ sizeMb: number | null; limitMb: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    adminService
      .getStatistics()
      .then((data) => !cancelled && setStats(data))
      .catch(
        (err) =>
          !cancelled && setError(err instanceof Error ? err.message : 'تعذّر تحميل الأرقام.'),
      );
    adminService
      .jobsOverview()
      .then((data) => !cancelled && setDatabase(data.database))
      .catch(() => undefined);
    // One at a time: the free server is small, and these are only extras.
    void (async () => {
      for (const check of CHECKS) {
        const filter = {
          limit: 1,
          hasSourceMatch: check.href.includes('no-match') ? false : undefined,
          missingArabicTitle: check.href.includes('no-arabic-title') ? true : undefined,
          missingArtwork: check.href.includes('no-artwork') ? true : undefined,
        };
        try {
          const { meta } = await (check.kind === 'movie'
            ? adminService.listMovies(filter)
            : adminService.listShows(filter));
          if (cancelled) return;
          setCounts((c) => ({ ...c, [check.href]: meta.total }));
        } catch {
          // The row still opens its list without a number.
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (isLoading || !user) return null;

  const tiles = [
    { label: 'الأفلام', value: stats?.movies, Icon: Film, href: '/movies' },
    { label: 'المسلسلات', value: stats?.shows, Icon: Tv, href: '/shows' },
    { label: 'الحلقات', value: stats?.episodes, Icon: Clapperboard, href: '/shows' },
    { label: 'المستخدمون', value: stats?.users, Icon: Users, href: '/users' },
  ];
  const used = database?.sizeMb
    ? Math.min(100, Math.round((database.sizeMb / database.limitMb) * 100))
    : 0;

  return (
    <AdminLayout>
      <PageHeader title="الرئيسية" text="محتوى التطبيق وما يحتاج إلى مراجعة." />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        {tiles.map(({ label, value, Icon, href }) => (
          <Link
            key={label}
            href={href}
            className="card p-4 md:p-5 hover:border-zinc-600 transition-colors"
          >
            <Icon size={18} className="text-zinc-500 mb-4" />
            <div className="text-2xl md:text-3xl font-black tabular-nums">
              {value == null ? '—' : number(value)}
            </div>
            <div className="text-xs text-zinc-500 mt-1">{label}</div>
          </Link>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <section className="card overflow-hidden">
          <h2 className="text-sm font-black p-4 pb-2">للمراجعة</h2>
          {CHECKS.map(({ text, href }) => (
            <Link
              key={href}
              href={href}
              className="flex items-center gap-3 px-4 min-h-[48px] border-t border-zinc-900 text-sm hover:bg-zinc-900/60"
            >
              <span className="flex-1 min-w-0">{text}</span>
              <span className="font-bold tabular-nums">
                {counts[href] == null ? '' : number(counts[href])}
              </span>
              <ChevronLeft size={15} className="text-zinc-600" />
            </Link>
          ))}
        </section>

        <div className="space-y-4">
          <section className="card overflow-hidden">
            <h2 className="text-sm font-black p-4 pb-2">اختصارات</h2>
            {SHORTCUTS.map(({ href, title, text }) => (
              <Link
                key={href}
                href={href}
                className="flex items-center gap-3 px-4 py-3 border-t border-zinc-900 hover:bg-zinc-900/60"
              >
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-bold">{title}</span>
                  <span className="block text-xs text-zinc-500 mt-0.5">{text}</span>
                </span>
                <ChevronLeft size={15} className="text-zinc-600" />
              </Link>
            ))}
          </section>

          {database?.sizeMb != null && (
            <section className="card p-4">
              <div className="flex items-baseline justify-between gap-3 text-sm mb-3">
                <h2 className="font-black">مساحة قاعدة البيانات</h2>
                <span className="text-xs text-zinc-400 tabular-nums">
                  {number(database.sizeMb)} من {number(database.limitMb)} ميغابايت
                </span>
              </div>
              <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className={`h-full rounded-full ${used >= 80 ? 'bg-amber-400' : 'bg-white'}`}
                  style={{ width: `${used}%` }}
                />
              </div>
            </section>
          )}
        </div>
      </div>

      <Notice error={error} onClose={() => setError(null)} />
    </AdminLayout>
  );
}
