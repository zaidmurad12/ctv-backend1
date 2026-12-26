import type { MovieStatus, UserRole } from './types';

// Arabic names for the values the server speaks in codes.
export const STATUS_LABEL: Record<MovieStatus, string> = {
  DRAFT: 'مسودة',
  PENDING: 'قيد الانتظار',
  PUBLISHED: 'منشور',
  REMOVED: 'مؤرشف',
  INACTIVE: 'غير نشط',
};

export function statusLabel(status: string | null | undefined): string {
  return STATUS_LABEL[status as MovieStatus] ?? status ?? '';
}

export const ROLE_LABEL: Record<UserRole, string> = {
  ADMIN: 'مدير',
  EDITOR: 'محرّر',
  VIEWER: 'مشاهد',
};

const languageNames =
  typeof Intl !== 'undefined' && 'DisplayNames' in Intl
    ? new Intl.DisplayNames(['ar'], { type: 'language', fallback: 'none' })
    : null;

// "ar" -> "العربية". TMDB's own "cn" (Cantonese) isn't an ISO code.
export function languageLabel(code: string): string {
  if (code === 'cn') return 'الكانتونية';
  if (code === 'xx') return 'بدون لغة';
  try {
    return languageNames?.of(code) ?? code;
  } catch {
    return code;
  }
}

const GENRE_AR: Record<string, string> = {
  Action: 'أكشن',
  'Action & Adventure': 'أكشن ومغامرة',
  Adventure: 'مغامرة',
  Animation: 'رسوم متحركة',
  Comedy: 'كوميديا',
  Crime: 'جريمة',
  Documentary: 'وثائقي',
  Drama: 'دراما',
  Family: 'عائلي',
  Fantasy: 'فانتازيا',
  History: 'تاريخي',
  Horror: 'رعب',
  Kids: 'أطفال',
  Music: 'موسيقى',
  Musical: 'موسيقي',
  Mystery: 'غموض',
  News: 'أخبار',
  Reality: 'تلفزيون الواقع',
  Romance: 'رومانسي',
  'Sci-Fi & Fantasy': 'خيال علمي وفانتازيا',
  'Science Fiction': 'خيال علمي',
  Soap: 'مسلسلات طويلة',
  Talk: 'حواري',
  'TV Movie': 'فيلم تلفزيوني',
  Thriller: 'إثارة',
  War: 'حرب',
  'War & Politics': 'حرب وسياسة',
  Western: 'غربي',
};

export function genreLabel(name: string): string {
  return GENRE_AR[name] ?? name;
}
