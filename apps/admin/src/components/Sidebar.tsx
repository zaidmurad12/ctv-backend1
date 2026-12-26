import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import {
  Download,
  Film,
  House,
  LayoutList,
  LogOut,
  Menu,
  RefreshCw,
  ScanSearch,
  Search,
  Tv,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface NavItem {
  href: string;
  label: string;
  Icon: typeof Film;
}

const HOME: NavItem = { href: '/', label: 'الرئيسية', Icon: House };
const MOVIES: NavItem = { href: '/movies', label: 'الأفلام', Icon: Film };
const SHOWS: NavItem = { href: '/shows', label: 'المسلسلات', Icon: Tv };
const ROWS: NavItem = { href: '/home-sections', label: 'واجهة التطبيق', Icon: LayoutList };

const NAV: Array<{ title: string | null; items: NavItem[] }> = [
  { title: null, items: [HOME] },
  { title: 'المحتوى', items: [MOVIES, SHOWS, ROWS] },
  {
    title: 'إضافة وتحديث',
    items: [
      { href: '/discover', label: 'إضافة من TMDB', Icon: Search },
      { href: '/source-import', label: 'إضافة من المصادر', Icon: Download },
      { href: '/source-check', label: 'فحص التوفّر', Icon: ScanSearch },
      { href: '/jobs', label: 'التحديث التلقائي', Icon: RefreshCw },
    ],
  },
  { title: 'الإدارة', items: [{ href: '/users', label: 'المستخدمون', Icon: Users }] },
];

// On a phone these four stay one tap away at the bottom of the screen; the rest opens from "المزيد".
const PHONE_TABS: NavItem[] = [HOME, MOVIES, SHOWS, { ...ROWS, label: 'الواجهة' }];

function isActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  if (href === ROWS.href && pathname.startsWith('/banner')) return true;
  return pathname === href || pathname.startsWith(`${href}/`);
}

// `open`/`onClose` only matter on a phone, where this is a drawer; from `md` up it is a fixed column.
function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { user, logout } = useAuth();

  return (
    <>
      {open && <div className="fixed inset-0 bg-black/70 z-40 md:hidden" onClick={onClose} />}
      <aside
        className={`w-64 max-w-[82vw] shrink-0 h-[100dvh] flex flex-col border-e border-zinc-800/80 bg-[#0a0a0b] p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] z-50 fixed top-0 start-0 transition-transform md:sticky md:visible md:translate-x-0 md:rtl:translate-x-0 ${
          open ? 'translate-x-0' : 'invisible -translate-x-full rtl:translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between ps-3 py-3 mb-2">
          <div className="text-lg tracking-wide" dir="ltr">
            <b className="font-black">CTV</b>PLUS
          </div>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="md:hidden icon-btn">
            <X size={18} />
          </button>
        </div>
        <nav className="flex flex-col flex-1 overflow-y-auto no-scrollbar">
          {NAV.map(({ title, items }) => (
            <div key={title ?? 'top'} className="mb-4">
              {title && (
                <div className="px-3 pb-1.5 text-[11px] font-bold text-zinc-600">{title}</div>
              )}
              {items.map(({ href, label, Icon }) => {
                const active = isActive(router.pathname, href);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={onClose}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-center gap-3 px-3 min-h-[44px] rounded-xl text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-white text-black'
                        : 'text-zinc-400 hover:bg-zinc-900 hover:text-white'
                    }`}
                  >
                    <Icon size={18} />
                    {label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="border-t border-zinc-800/80 pt-2">
          <div className="px-3 py-1.5 text-xs text-zinc-500 truncate" dir="ltr">
            {user?.email}
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full flex items-center gap-3 px-3 min-h-[44px] rounded-xl text-sm font-semibold text-zinc-400 hover:bg-zinc-900 hover:text-white transition-colors"
          >
            <LogOut size={18} />
            تسجيل الخروج
          </button>
        </div>
      </aside>
    </>
  );
}

function PhoneTabs({ onMore, moreActive }: { onMore: () => void; moreActive: boolean }) {
  const router = useRouter();
  const cls = (active: boolean) =>
    `flex-1 flex flex-col items-center justify-center gap-1 h-16 text-[11px] font-semibold ${
      active ? 'text-white' : 'text-zinc-500'
    }`;
  const pill = (active: boolean) =>
    `flex items-center justify-center w-12 h-7 rounded-full ${active ? 'bg-white text-black' : ''}`;
  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 flex bg-[#0a0a0b] border-t border-zinc-800/80 pb-[env(safe-area-inset-bottom)]">
      {PHONE_TABS.map(({ href, label, Icon }) => {
        const active = isActive(router.pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cls(active)}
          >
            <span className={pill(active)}>
              <Icon size={19} />
            </span>
            {label}
          </Link>
        );
      })}
      <button type="button" onClick={onMore} className={cls(moreActive)}>
        <span className={pill(moreActive)}>
          <Menu size={19} />
        </span>
        المزيد
      </button>
    </nav>
  );
}

export function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  // The page under the open drawer must not scroll along with it.
  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  return (
    <div className="flex min-h-[100dvh]">
      <Sidebar open={open} onClose={() => setOpen(false)} />
      {/* min-w-0: without it a long unbroken link anywhere inside stretches the page sideways. */}
      <main className="flex-1 min-w-0 overflow-x-clip px-4 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom))] md:p-8">
        <div className="mx-auto w-full max-w-6xl">{children}</div>
      </main>
      <PhoneTabs
        onMore={() => setOpen(true)}
        moreActive={!PHONE_TABS.some((t) => isActive(router.pathname, t.href))}
      />
    </div>
  );
}
