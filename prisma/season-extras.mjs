/**
 * A season's own pictures and people, beyond its episodes:
 *  - poster: TMDB's poster for that season (already imported before; kept here when missing),
 *  - backdrop: TMDB has no landscape picture per season. Each season gets one of the series' own
 *    official landscape pictures instead (assignSeasonBackdrops: season 1 the series' main one, the
 *    next seasons the next best-rated ones). Until that runs, the still of the season's first
 *    episode stands in,
 *  - cast and crew: TMDB's credits for that season (who is in it), linked to Person rows.
 *
 * Shared by the import of a title (bootstrap-importer.mjs importShow), the episodes job
 * (reimport-published-shows.mjs: new seasons, and a pass that fills the seasons imported before
 * this existed) and nothing else. An admin's choice (poster/backdrop picked in the panel) is never
 * replaced: pictures are only written where the season has none.
 *
 * The season data passed in must be fetched with append_to_response=credits.
 */

const SEASON_CAST_MAX = 15;
const SEASON_CREW_MAX = 10;

const CREW_ROLE_MAP = {
  Director: 'Director',
  Writer: 'Writer',
  Screenplay: 'Writer',
  Story: 'Writer',
  Producer: 'Producer',
  'Executive Producer': 'Producer',
  'Original Music Composer': 'Composer',
  Music: 'Composer',
  Editor: 'Editor',
  'Director of Photography': 'Cinematographer',
};

function imageUrl(base, size, filePath) {
  return filePath ? `${base}${size}${filePath}` : null;
}

/**
 * The database is changed by hand (no migrations): the columns and tables this needs are created
 * here when missing - the API does the same at startup (PrismaService), whichever runs first.
 */
export async function ensureSeasonExtrasSchema(prisma) {
  const statements = [
    `alter table "Season" add column if not exists "backdrop" varchar(1000)`,
    `alter table "Season" add column if not exists "extrasAt" timestamp(3)`,
    `create table if not exists "SeasonCastMember" (
       "seasonId" text not null references "Season"(id) on delete cascade on update cascade,
       "personId" text not null references "Person"(id) on delete cascade on update cascade,
       "character" varchar(500),
       "order" integer not null default 0,
       primary key ("seasonId", "personId"))`,
    `create index if not exists "SeasonCastMember_personId_idx" on "SeasonCastMember"("personId")`,
    `create table if not exists "SeasonCrewMember" (
       "seasonId" text not null references "Season"(id) on delete cascade on update cascade,
       "personId" text not null references "Person"(id) on delete cascade on update cascade,
       "role" varchar(100) not null,
       primary key ("seasonId", "personId", "role"))`,
    `create index if not exists "SeasonCrewMember_personId_idx" on "SeasonCrewMember"("personId")`,
    `alter table "TVShow" add column if not exists "seasonArtAt" timestamp(3)`,
  ];
  for (const sql of statements) await prisma.$executeRawUnsafe(sql);
}

/** The season's landscape picture: its first episode's still (by episode order) that exists. */
export function pickSeasonBackdrop(seasonData, imgBase) {
  const withStill = (seasonData?.episodes ?? [])
    .filter((ep) => ep.still_path)
    .sort((a, b) => a.episode_number - b.episode_number);
  return withStill[0] ? imageUrl(imgBase, 'w1280', withStill[0].still_path) : null;
}

/**
 * A person row for a season credit, without the per-person detail request and biography
 * translation the title import does (a season adds many guest actors; their details are filled
 * later by prisma/backfill-person-details.mjs). An existing person is only linked.
 */
async function ensurePersonLite(prisma, imgBase, cache, p) {
  const key = String(p.id);
  if (cache.has(key)) return cache.get(key);
  const existing = await prisma.person.findUnique({ where: { tmdbId: key }, select: { id: true } });
  let id = existing?.id;
  if (!id) {
    try {
      const created = await prisma.person.create({
        data: {
          tmdbId: key,
          name: p.name,
          photo: imageUrl(imgBase, 'w500', p.profile_path),
          popularity: p.popularity ?? null,
        },
        select: { id: true },
      });
      id = created.id;
    } catch (err) {
      // Created meanwhile by another import running in parallel.
      if (err.code !== 'P2002') throw err;
      id = (await prisma.person.findUnique({ where: { tmdbId: key }, select: { id: true } }))?.id;
    }
  }
  cache.set(key, id);
  return id;
}

/**
 * Fills the season's missing pictures and its cast/crew from TMDB season data (fetched with
 * append_to_response=credits), and marks it done (extrasAt). Returns what was added.
 */
export async function applySeasonExtras(prisma, imgBase, seasonId, seasonData, personCache = new Map()) {
  const current = await prisma.season.findUnique({
    where: { id: seasonId },
    select: { poster: true, backdrop: true },
  });
  if (!current) return { pictures: 0, cast: 0, crew: 0 };
  const data = { extrasAt: new Date() };
  let pictures = 0;
  if (!current.poster && seasonData.poster_path) {
    data.poster = imageUrl(imgBase, 'w500', seasonData.poster_path);
    pictures++;
  }
  if (!current.backdrop) {
    const backdrop = pickSeasonBackdrop(seasonData, imgBase);
    if (backdrop) {
      data.backdrop = backdrop;
      pictures++;
    }
  }

  const castList = (seasonData.credits?.cast ?? [])
    .slice()
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
    .slice(0, SEASON_CAST_MAX);
  const castRows = [];
  for (const [i, c] of castList.entries()) {
    const personId = await ensurePersonLite(prisma, imgBase, personCache, c);
    if (personId) castRows.push({ seasonId, personId, character: c.character?.slice(0, 500) || null, order: c.order ?? i });
  }

  const crewByKey = new Map();
  for (const member of seasonData.credits?.crew ?? []) {
    const role = CREW_ROLE_MAP[member.job];
    if (role && !crewByKey.has(`${member.id}|${role}`)) crewByKey.set(`${member.id}|${role}`, { person: member, role });
  }
  const crewRows = [];
  for (const { person, role } of [...crewByKey.values()].slice(0, SEASON_CREW_MAX)) {
    const personId = await ensurePersonLite(prisma, imgBase, personCache, person);
    if (personId) crewRows.push({ seasonId, personId, role });
  }

  const [cast, crew] = await Promise.all([
    castRows.length ? prisma.seasonCastMember.createMany({ data: castRows, skipDuplicates: true }) : { count: 0 },
    crewRows.length ? prisma.seasonCrewMember.createMany({ data: crewRows, skipDuplicates: true }) : { count: 0 },
  ]);
  const updated = await prisma.season.update({ where: { id: seasonId }, data, select: { showId: true } });
  // The show's seasons get their series pictures (again) on the next assignSeasonBackdrops pass.
  await prisma.$executeRaw`update "TVShow" set "seasonArtAt" = null where id = ${updated.showId}`;
  return { pictures, cast: cast.count, crew: crew.count };
}

/** The file name a TMDB picture URL ends with, whatever its size (w780/w1280/original). */
function tmdbFile(url) {
  return url ? url.slice(url.lastIndexOf('/')) : null;
}

/**
 * The series' landscape pictures from TMDB's /tv/{id}/images, best first: pictures without text
 * before the ones with a title written on them, then by rating.
 */
export function rankSeriesBackdrops(imagesData) {
  return (imagesData?.backdrops ?? [])
    .filter((b) => b.file_path && (b.width ?? 1280) >= 1280)
    .sort(
      (a, b) =>
        (a.iso_639_1 ? 1 : 0) - (b.iso_639_1 ? 1 : 0) ||
        (b.vote_average ?? 0) - (a.vote_average ?? 0) ||
        (b.vote_count ?? 0) - (a.vote_count ?? 0),
    )
    .map((b) => b.file_path);
}

/**
 * Gives each season of a show its own official series landscape picture: season 1 the show's
 * main one (the slider's), the next seasons the next pictures in rankSeriesBackdrops' order,
 * starting over when there are more seasons than pictures; specials (season 0) last.
 * A season keeps a picture someone chose (anything but an empty one or one of its own episodes'
 * stills, which is what applySeasonExtras puts there). Marks the show done (seasonArtAt).
 */
export async function assignSeasonBackdrops(prisma, imgBase, show, imagesData) {
  const seasons = await prisma.season.findMany({
    where: { showId: show.id },
    select: {
      id: true,
      seasonNumber: true,
      backdrop: true,
      episodes: { where: { stillImage: { not: null } }, select: { stillImage: true } },
    },
    orderBy: { seasonNumber: 'asc' },
  });
  const ordered = [...seasons.filter((sn) => sn.seasonNumber > 0), ...seasons.filter((sn) => sn.seasonNumber <= 0)];
  const isAuto = (sn) =>
    !sn.backdrop || sn.episodes.some((ep) => tmdbFile(ep.stillImage) === tmdbFile(sn.backdrop));
  const kept = new Set(ordered.filter((sn) => !isAuto(sn)).map((sn) => tmdbFile(sn.backdrop)));
  const main = tmdbFile(show.backdrop);
  // The main picture as it is when it isn't a TMDB one (an admin's own link); TMDB ones at w1280.
  const mainUrl = show.backdrop && !/image\.tmdb\.org/.test(show.backdrop) ? show.backdrop : main ? `${imgBase}w1280${main}` : null;
  const urls = [
    ...(mainUrl ? [mainUrl] : []),
    ...rankSeriesBackdrops(imagesData)
      .filter((f) => f !== main)
      .map((f) => `${imgBase}w1280${f}`),
  ];
  // A picture already chosen for a season is not handed out again while others are left.
  const free = urls.filter((u) => !kept.has(tmdbFile(u)));
  const pool = free.length ? free : urls;
  let changed = 0;
  if (pool.length) {
    let next = 0;
    for (const season of ordered) {
      if (!isAuto(season)) continue;
      const url = pool[next % pool.length];
      next++;
      if (url === season.backdrop) continue;
      await prisma.season.update({ where: { id: season.id }, data: { backdrop: url } });
      changed++;
    }
  }
  await prisma.$executeRaw`update "TVShow" set "seasonArtAt" = now() where id = ${show.id}`;
  return changed;
}
