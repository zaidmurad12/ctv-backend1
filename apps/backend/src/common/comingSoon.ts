// The sources list some new titles before they are really out: the entry holds only the trailer and
// its name ends in "- قريباً" / "- Coming Soon" (e.g. "Victorian Psycho - Coming Soon"). The title
// is still linked and shown, but marked `comingSoon` so the app can put a "قريباً" badge on it.
//
// A title counts as coming soon while every source entry linked to it (SourceCatalogItem MATCHED)
// carries the suffix; once a source lists the real film (a new entry, or the same one renamed), it
// no longer does and the mark is cleared by the next recompute.

// Only at the END of the name and after a dash ("X - قريباً"), so an ordinary title that contains
// the word is not caught. Covers قريبا / قريباً / قريبًا (the tanween on either side of the alef).
const SUFFIX_AR = 'قريب(?:اً|ًا|ا)';
const SUFFIX_EN = 'coming\\s*soon';
const COMING_SOON_END = new RegExp(`[-–—|:(]\\s*(${SUFFIX_AR}|${SUFFIX_EN})[\\s.!)]*$`, 'i');
const STRIP = new RegExp(`\\s*[-–—|:(]\\s*(${SUFFIX_AR}|${SUFFIX_EN})[\\s.!)]*$`, 'i');

export function isComingSoonTitle(...titles: Array<string | null | undefined>): boolean {
  return titles.some((t) => !!t && COMING_SOON_END.test(t.trim()));
}

/** The title without its " - Coming Soon" / " - قريباً" ending, for matching against TMDB / the catalog. */
export function stripComingSoon(title: string | null | undefined): string | undefined {
  if (title == null) return undefined;
  return title.replace(STRIP, '').trim();
}

// Postgres side of the same test (the ~* regex dialect accepts the same pattern).
const SQL_TEST = (column: string) =>
  `coalesce(c."${column}", '') ~* '[-–—|:(][[:space:]]*(${SUFFIX_AR}|coming[[:space:]]*soon)[[:space:].!)]*$'`;

/** Recomputes Movie/TVShow."comingSoon" from the linked source entries (every title that has any). */
export function comingSoonRecomputeSql(): string[] {
  return [
    ['Movie', 'matchedMovieId'],
    ['TVShow', 'matchedShowId'],
  ]
    .map(
      ([table, column]) =>
        `update "${table}" t set "comingSoon" = x.soon
       from (select c."${column}" as id, bool_and(${SQL_TEST('enTitle')} or ${SQL_TEST('arTitle')}) as soon
             from "SourceCatalogItem" c
             where c.status = 'MATCHED' and c."${column}" is not null
             group by c."${column}") x
       where t.id = x.id and t."comingSoonOverride" is null and t."comingSoon" is distinct from x.soon`,
    )
    .concat(
      // An admin's manual mark (comingSoonOverride) wins.
      ['Movie', 'TVShow'].map(
        (table) =>
          `update "${table}" set "comingSoon" = "comingSoonOverride"
         where "comingSoonOverride" is not null and "comingSoon" is distinct from "comingSoonOverride"`,
      ),
    );
}
