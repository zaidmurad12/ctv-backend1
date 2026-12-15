/**
 * Money Heist (La casa de papel, TMDB 71446): the playback sources split it into 5 seasons
 * (13, 6, 8, 8, 10 episodes) while TMDB has 3 (15, 16, 10). The admin "restructure seasons" tool
 * moved our episode rows into the source layout, but in plain order, so the titles, pictures and
 * stories ended up shifted against the sources (and a few duplicate rows were left in season 5).
 *
 * This puts the right TMDB episode on each source position:
 *   source S1 (13, Netflix's re-cut of the first 9 TV episodes) -> TMDB S1 E1-9, spread over 13
 *     (TMDB has no data per re-cut episode: the picture and story of the TV episode it falls in)
 *   source S2 (6, the remaining TV episodes as broadcast)        -> TMDB S1 E10-15
 *   source S3 (8, Part 3) -> TMDB S2 E1-8,  source S4 (8, Part 4) -> TMDB S2 E9-16
 *   source S5 (10, Part 5) -> TMDB S3 E1-10
 * Runtimes come from the source's own files. Episode rows are updated in place (their streams and
 * watch history stay); only rows past a season's source count are deleted.
 *
 *   node prisma/fix-money-heist.mjs           (shows what would change)
 *   node prisma/fix-money-heist.mjs --apply
 */
import { PrismaClient } from '@prisma/client';
import { tmdbGet } from './bootstrap-importer.mjs';

const APPLY = process.argv.includes('--apply');
const TMDB_ID = '71446';
const prisma = new PrismaClient();

// Source runtimes (minutes), per source season, from Cinemana's /videoSeason list.
const SOURCE_RUNTIMES = [
  [47, 41, 51, 51, 43, 44, 48, 44, 43, 55, 42, 44, 55],
  [63, 63, 64, 71, 64, 69],
  [50, 41, 49, 43, 49, 46, 44, 57],
  [53, 44, 42, 53, 43, 46, 52, 60],
  [49, 52, 50, 52, 55, 54, 54, 50, 52, 76],
];
// [TMDB season, first TMDB episode] per source season; season 1 is spread (see above).
const PLAN = [
  { tmdbSeason: 1, count: 13, spread: 9 },
  { tmdbSeason: 1, count: 6, from: 10 },
  { tmdbSeason: 2, count: 8, from: 1 },
  { tmdbSeason: 2, count: 8, from: 9 },
  { tmdbSeason: 3, count: 10, from: 1 },
];

async function main() {
  const config = await tmdbGet('/configuration');
  const imgBase = config.images.secure_base_url;
  const tmdb = {};
  for (const n of [1, 2, 3]) {
    const [en, ar] = await Promise.all([
      tmdbGet(`/tv/${TMDB_ID}/season/${n}`, { language: 'en-US' }),
      tmdbGet(`/tv/${TMDB_ID}/season/${n}`, { language: 'ar' }),
    ]);
    const arByNumber = new Map((ar.episodes ?? []).map((e) => [e.episode_number, e]));
    tmdb[n] = new Map((en.episodes ?? []).map((e) => [e.episode_number, { en: e, ar: arByNumber.get(e.episode_number) }]));
    console.log(`TMDB season ${n}: ${tmdb[n].size} episodes`);
  }
  if (tmdb[1].size < 15 || tmdb[2].size < 16 || tmdb[3].size < 10) throw new Error('TMDB layout is not 15/16/10 any more - stopping.');

  const show = await prisma.tVShow.findFirst({
    where: { tmdbId: TMDB_ID, deletedAt: null },
    include: {
      seasons: {
        where: { seasonNumber: { gte: 1 } },
        orderBy: { seasonNumber: 'asc' },
        include: { episodes: { orderBy: { episodeNumber: 'asc' }, include: { providers: true } } },
      },
    },
  });
  if (!show) throw new Error('Money Heist not found.');
  if (show.seasons.length !== 5) throw new Error(`Expected 5 seasons, found ${show.seasons.length}.`);

  let updated = 0;
  let deleted = 0;
  for (const [index, plan] of PLAN.entries()) {
    const season = show.seasons[index];
    console.log(`\nSeason ${season.seasonNumber}: ${season.episodes.length} rows, source has ${plan.count}`);
    const extra = season.episodes.filter((e) => e.episodeNumber > plan.count);
    for (const e of extra) {
      const streams = e.providers.length;
      console.log(`  delete E${e.episodeNumber} "${e.title}" (${streams} provider links)`);
      if (APPLY) await prisma.episode.delete({ where: { id: e.id } });
      deleted++;
    }
    let firstAir = null;
    for (let k = 1; k <= plan.count; k++) {
      const tmdbEpisode = plan.spread ? Math.ceil((k * plan.spread) / plan.count) : plan.from + k - 1;
      const src = tmdb[plan.tmdbSeason].get(tmdbEpisode);
      if (!src) throw new Error(`TMDB S${plan.tmdbSeason}E${tmdbEpisode} missing.`);
      const { en, ar } = src;
      // The broadcast-era TMDB titles are just "Episode N": numbered by the source position instead.
      const generic = /^Episode \d+$/i.test(en.name ?? '');
      const data = {
        title: generic ? `Episode ${k}` : en.name,
        titleAr: generic ? `الحلقة ${k}` : ar?.name && !/^الحلقة \d+$/.test(ar.name) ? ar.name : null,
        overview: en.overview || null,
        overviewAr: ar?.overview || null,
        airDate: en.air_date ? new Date(en.air_date) : null,
        runtime: SOURCE_RUNTIMES[index][k - 1] ?? en.runtime ?? null,
        rating: en.vote_average ?? null,
        voteCount: en.vote_count ?? 0,
        stillImage: en.still_path ? `${imgBase}w300${en.still_path}` : null,
      };
      if (!firstAir && data.airDate) firstAir = data.airDate;
      const row = season.episodes.find((e) => e.episodeNumber === k);
      console.log(`  E${k} <- TMDB S${plan.tmdbSeason}E${tmdbEpisode}: ${data.title} / ${data.titleAr ?? '-'}${row ? '' : ' (new row)'}`);
      if (!APPLY) continue;
      const saved = row
        ? await prisma.episode.update({ where: { id: row.id }, data })
        : await prisma.episode.create({ data: { ...data, seasonId: season.id, episodeNumber: k } });
      // The TMDB link (provider externalId "<tmdbId>-S<n>E<n>") follows, so later passes read the right episode.
      for (const p of row?.providers ?? []) {
        if (p.externalId && /-S\d+E\d+$/.test(p.externalId)) {
          await prisma.episodeProvider.update({
            where: { id: p.id },
            data: { externalId: `${TMDB_ID}-S${plan.tmdbSeason}E${tmdbEpisode}` },
          });
        }
      }
      updated += saved ? 1 : 0;
    }
    if (APPLY) {
      await prisma.season.update({
        where: { id: season.id },
        data: { episodeCount: plan.count, ...(firstAir ? { airDate: firstAir } : {}) },
      });
    }
  }
  if (APPLY) {
    await prisma.tVShow.update({
      where: { id: show.id },
      data: { numberOfSeasons: 5, numberOfEpisodes: PLAN.reduce((sum, p) => sum + p.count, 0) },
    });
  }
  console.log(`\n${APPLY ? 'Done' : 'Dry run'}: ${updated} episodes updated, ${deleted} extra rows ${APPLY ? 'deleted' : 'to delete'}.`);
}

main()
  .catch((err) => {
    console.error('Failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
