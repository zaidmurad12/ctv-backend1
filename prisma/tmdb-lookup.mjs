/**
 * Read-only TMDB lookups for the scheduled source-catalog importer - never writes to the DB
 * (that's import-one.mjs's job, via TmdbImportService). Reuses bootstrap-importer.mjs's own
 * tested tmdbGet() (API key, retry/backoff) rather than a second raw fetch.
 *
 * Usage:
 *   node prisma/tmdb-lookup.mjs --mode=find-by-imdb --imdbId=tt1234567
 *   node prisma/tmdb-lookup.mjs --mode=search --type=movie|show --query=<title> [--year=YYYY]
 * Prints one JSON object as the last line of stdout on success.
 */
import { tmdbGet } from './bootstrap-importer.mjs';

function arg(name) {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

async function main() {
  const mode = arg('mode');

  if (mode === 'find-by-imdb') {
    const imdbId = arg('imdbId');
    if (!imdbId) throw new Error('Missing --imdbId=<tt...>');
    const result = await tmdbGet(`/find/${encodeURIComponent(imdbId)}`, { external_source: 'imdb_id' });
    console.log(JSON.stringify({ movie_results: result.movie_results ?? [], tv_results: result.tv_results ?? [] }));
    return;
  }

  if (mode === 'search') {
    const type = arg('type');
    const query = arg('query');
    const year = arg('year');
    if (type !== 'movie' && type !== 'show') throw new Error('Usage: --type=movie|show');
    if (!query) throw new Error('Missing --query=<title>');
    const params = { query };
    if (year) params.year = year;
    const result = await tmdbGet(type === 'show' ? '/search/tv' : '/search/movie', params);
    console.log(JSON.stringify({ results: result.results ?? [] }));
    return;
  }

  // Popularity-sorted browse for the TMDB-first import (no CEE/Cinemana involved). --languages
  // takes TMDB's own OR syntax ("fr|es|ko"); --minVotes filters out zero-vote noise;
  // --releasedAfter (YYYY-MM-DD) narrows to recent releases for the "latest" pass.
  if (mode === 'discover') {
    const type = arg('type');
    if (type !== 'movie' && type !== 'show') throw new Error('Usage: --type=movie|show');
    const params = {
      sort_by: 'popularity.desc',
      include_adult: 'false',
      page: arg('page') ?? '1',
      language: 'en-US',
    };
    const languages = arg('languages');
    if (languages) params.with_original_language = languages;
    const minVotes = arg('minVotes');
    if (minVotes) params['vote_count.gte'] = minVotes;
    const releasedAfter = arg('releasedAfter');
    if (releasedAfter) params[type === 'show' ? 'first_air_date.gte' : 'primary_release_date.gte'] = releasedAfter;
    const result = await tmdbGet(type === 'show' ? '/discover/tv' : '/discover/movie', params);
    console.log(JSON.stringify({ results: result.results ?? [], total_pages: result.total_pages ?? 1 }));
    return;
  }

  // Generic read-only page fetch for admin-built home rows (presets, TMDB user lists, discover
  // queries) - the path is whitelisted here AND in TmdbLookupService, never a free-form URL.
  if (mode === 'endpoint') {
    const endpointPath = arg('path');
    if (!endpointPath || !/^\/(movie\/(top_rated|popular|now_playing|upcoming)|tv\/(top_rated|popular|on_the_air|airing_today)|trending\/(movie|tv)\/(day|week)|discover\/(movie|tv)|list\/\d+)$/.test(endpointPath)) {
      throw new Error('Unsupported --path');
    }
    const params = JSON.parse(arg('params') ?? '{}');
    const result = await tmdbGet(endpointPath, params);
    console.log(
      JSON.stringify({
        results: result.results ?? result.items ?? [],
        total_pages: result.total_pages ?? 1,
        // Only a /list/<id> response has these - used for the admin's paste-a-link preview.
        name: result.name ?? null,
        description: result.description ?? null,
        item_count: result.item_count ?? null,
      }),
    );
    return;
  }

  // Every picture TMDB has for a title (or one of a series' seasons) - the admin panel's picture
  // picker. --kind=movie|tv --tmdbId=N [--season=N]. For a season: its posters, its episodes'
  // stills (landscape) and the series' own backdrops.
  if (mode === 'images') {
    const kind = arg('kind');
    const tmdbId = arg('tmdbId');
    const season = arg('season');
    if ((kind !== 'movie' && kind !== 'tv') || !/^\d+$/.test(tmdbId ?? '')) throw new Error('Usage: --kind=movie|tv --tmdbId=N');
    const pick = (list) =>
      (list ?? [])
        .map((i) => ({ path: i.file_path, lang: i.iso_639_1 ?? null, width: i.width, height: i.height, votes: i.vote_count ?? 0, rating: i.vote_average ?? 0 }))
        .sort((a, b) => b.rating - a.rating || b.votes - a.votes)
        .slice(0, 80);
    if (season != null) {
      if (!/^\d+$/.test(season)) throw new Error('Bad --season');
      const [images, detail, show] = await Promise.all([
        tmdbGet(`/tv/${tmdbId}/season/${season}/images`),
        tmdbGet(`/tv/${tmdbId}/season/${season}`, { language: 'en-US' }),
        tmdbGet(`/tv/${tmdbId}/images`),
      ]);
      const stills = (detail.episodes ?? [])
        .filter((e) => e.still_path)
        .map((e) => ({ path: e.still_path, lang: null, width: null, height: null, votes: 0, rating: 0, episode: e.episode_number }));
      console.log(JSON.stringify({ posters: pick(images.posters), backdrops: [...stills, ...pick(show.backdrops)], logos: [] }));
      return;
    }
    const images = await tmdbGet(`/${kind}/${tmdbId}/images`);
    console.log(JSON.stringify({ posters: pick(images.posters), backdrops: pick(images.backdrops), logos: pick(images.logos) }));
    return;
  }

  throw new Error('Usage: --mode=find-by-imdb|search|discover|endpoint|images ...');
}

main().catch((error) => {
  console.error('tmdb-lookup failed:', error);
  process.exitCode = 1;
});
