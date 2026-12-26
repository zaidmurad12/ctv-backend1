import { Controller, Get, Injectable, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/decorators.js';
import { PrismaService } from '../prisma/prismaService.js';
import type { FeaturedItemDto } from './dto.js';
import { MovieQueryRepository } from './infrastructure/movieQueryRepository.js';
import { ShowQueryRepository } from './infrastructure/showQueryRepository.js';
import { parseSectionRule, type SectionRule } from '../common/sectionRule.js';
import { PublicCache } from '../common/interceptors/publicCacheInterceptor.js';

export interface HomeSectionDto {
  id: string;
  kind: 'RECENT' | 'POPULAR' | 'TOP_RATED' | 'SERIES' | 'CUSTOM' | 'RULE';
  titleAr: string;
  titleEn: string;
  // null for the four built-in kinds - the app already computes those lists itself from the
  // catalog; only CUSTOM/RULE rows carry an explicit item list.
  items: FeaturedItemDto[] | null;
  // Whether this row's own maxItems cap is actually hiding more matches - the app's "View more"
  // card is offered only when this is true (for CUSTOM/RULE; the four built-in kinds are always
  // eligible client-side, since any real catalog has well over 20 of each). Without this, a rule
  // row capped at exactly its own maxItems (the common case) looked identical to one that
  // genuinely had no more, so "View more" never appeared even after an admin imported enough
  // titles to exceed it.
  hasMore: boolean;
  // The admin's own "Top 10" row (drawn with big numerals). Only sent when the app asks for it
  // (?topTen=true); empty items = the admin hid it.
  topTen?: true;
}

function isAvailable(item: {
  hasSourceMatch?: boolean | null;
  hasPlayableStream?: boolean;
}): boolean {
  return item.hasSourceMatch === true || item.hasPlayableStream === true;
}

// Setting row naming the home section whose titles fill the app's top slider (/movies/featured)
// instead of the admin's hand-picked banner titles / the newest titles. Absent = the old behaviour.
export const HERO_SECTION_SETTING = 'home.heroSectionId';
// How many titles the slider shows when it comes from a section.
const HERO_SECTION_ITEMS = 10;
// Setting row naming the custom section that is Home's "Top 10" row. Absent = the app builds that
// row itself from the ten most popular films.
export const TOP_TEN_SECTION_SETTING = 'home.topTenSectionId';
export const TOP_TEN_ITEMS = 10;

// How recently a series' new season must have premiered to count as "recently added".
const NEW_SEASON_DAYS = 21;
// Only titles released within this long count as "recently added" - an old film a source has just
// added stays out (a new season of an older series still counts: the season itself is new).
const RECENT_RELEASE_DAYS = 365;

@Injectable()
export class HomeSectionsUseCases {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly movies: MovieQueryRepository,
    private readonly shows: ShowQueryRepository,
  ) {}

  // Rule-driven rows (e.g. "newest Arabic movies") - straight from the live catalog, so a newly imported
  // title shows up in them without anyone touching the section. Always asks for one more than `limit` -
  // getting it back is the (cheap) way both this and the admin's own preview know there's more to offer
  // a "View more" screen for, without a separate count query.
  private async ruleItems(
    rule: SectionRule,
    limit: number,
    available = false,
  ): Promise<{ items: FeaturedItemDto[]; hasMore: boolean }> {
    if (rule.sort === 'sourceAdded') return this.sourceAddedItems(rule.media, limit);
    const sort = rule.sort === 'newest' ? 'releaseDate' : rule.sort;
    // Only a rating sort needs a vote floor (a title with three votes shouldn't rank first) - and the floor
    // has to fit the catalog: Arabic/Turkish titles rarely have 50 votes on TMDB, which used to make the
    // row come back empty. Explicit minVotes always wins.
    const defaultFloor = rule.sort === 'rating' ? (rule.language ? 5 : 50) : undefined;
    const explicitFloor = rule.minVotes;
    const capLimit = limit + 1;
    const attempt = async (minVotes: number | undefined): Promise<FeaturedItemDto[]> => {
      // Newest excludes titles whose release date is still in the future (announced, not out yet).
      const fetchLimit = rule.sort === 'newest' ? capLimit * 2 : capLimit;
      const params = {
        sort,
        language: rule.language,
        genre: rule.genre,
        country: rule.country,
        person: rule.person,
        collection: rule.collection,
        yearFrom: rule.yearFrom,
        yearTo: rule.yearTo,
        minVotes,
        minRating: rule.minRating,
        limit: fetchLimit,
        page: 1,
        available,
      };
      const [movies, shows] = await Promise.all([
        rule.media === 'series' ? { items: [] } : this.movies.list(params),
        rule.media === 'movie' || rule.collection ? { items: [] } : this.shows.list(params),
      ]);
      let items: FeaturedItemDto[] = [
        ...movies.items.map((movie) => ({ ...movie, type: 'movie' as const })),
        ...shows.items.map((show) => ({ ...show, type: 'show' as const })),
      ];
      if (rule.sort === 'newest') {
        const now = Date.now();
        items = items.filter(
          (item) => !item.releaseDate || new Date(item.releaseDate).getTime() <= now,
        );
        items.sort(
          (a, b) => new Date(b.releaseDate ?? 0).getTime() - new Date(a.releaseDate ?? 0).getTime(),
        );
      } else if (rule.sort === 'rating') {
        items.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
      }
      // (popularity: each list already comes back popularity-ordered; movies and shows simply follow one another)
      return items.slice(0, capLimit);
    };
    const first = await attempt(explicitFloor ?? defaultFloor);
    // A default floor that leaves nothing is dropped rather than showing an empty row.
    const raw =
      first.length === 0 && explicitFloor == null && defaultFloor != null
        ? await attempt(undefined)
        : first;
    return { items: raw.slice(0, limit), hasMore: raw.length > limit };
  }

  // The titles the sources added most recently, by sourceMatchedAt: when compatibility was turned on
  // (the source-check page - the only route for CEE, whose newly added list the TVs don't read) or a
  // TV's report of a source's newly added list made the server import the title. An old title a TV
  // reports again (usually for a new episode) isn't dated, so it doesn't jump ahead - plus compatible series whose newest season (2 or later) premiered in the last
  // NEW_SEASON_DAYS, by that premiere. The sources list a series under one number for all its
  // seasons, so a series reappearing there can't tell a new season from a new episode; the season's
  // own premiere can, and a new episode of a running season never moves the series. All of these
  // play from a source, so "available only" changes nothing here.
  private async sourceAddedItems(
    media: SectionRule['media'],
    limit: number,
  ): Promise<{ items: FeaturedItemDto[]; hasMore: boolean }> {
    const client = this.prismaService.client;
    const take = (limit + 1) * 3;
    const now = new Date();
    const releasedAfter = new Date(now.getTime() - RECENT_RELEASE_DAYS * 86_400_000);
    const recent = { releaseDate: { gte: releasedAfter } };
    const [seasons, matchedMovies, matchedShows] = await Promise.all([
      media === 'movie'
        ? []
        : client.season.findMany({
            where: {
              seasonNumber: { gte: 2 },
              airDate: { lte: now, gte: new Date(now.getTime() - NEW_SEASON_DAYS * 86_400_000) },
              show: { hasSourceMatch: true, deletedAt: null },
            },
            orderBy: { airDate: 'desc' },
            take,
            select: { showId: true, airDate: true },
          }),
      media === 'series'
        ? []
        : client.movie.findMany({
            where: {
              hasSourceMatch: true,
              sourceMatchedAt: { not: null },
              deletedAt: null,
              ...recent,
            },
            orderBy: { sourceMatchedAt: 'desc' },
            take,
            select: { id: true, sourceMatchedAt: true },
          }),
      media === 'movie'
        ? []
        : client.tVShow.findMany({
            where: {
              hasSourceMatch: true,
              sourceMatchedAt: { not: null },
              deletedAt: null,
              ...recent,
            },
            orderBy: { sourceMatchedAt: 'desc' },
            take,
            select: { id: true, sourceMatchedAt: true },
          }),
    ]);
    const latest = new Map<string, { movieId: string | null; showId: string | null; at: number }>();
    const add = (movieId: string | null, showId: string | null, at: Date | null) => {
      const key = movieId ? `m:${movieId}` : `s:${showId}`;
      const time = at?.getTime() ?? 0;
      if ((latest.get(key)?.at ?? -1) < time) latest.set(key, { movieId, showId, at: time });
    };
    for (const row of seasons) add(null, row.showId, row.airDate);
    for (const row of matchedMovies) add(row.id, null, row.sourceMatchedAt);
    for (const row of matchedShows) add(null, row.id, row.sourceMatchedAt);
    const ordered = [...latest.values()].sort((x, y) => y.at - x.at);
    const items = await this.customItems(ordered, limit + 1);
    return { items: items.slice(0, limit), hasMore: items.length > limit };
  }

  // For the admin's "what would this row show" preview - same computation the app gets.
  async previewRule(
    rule: SectionRule,
    limit: number,
  ): Promise<
    Array<{
      id: string;
      type: 'movie' | 'show';
      title: string;
      year: number | null;
      rating: number | null;
    }>
  > {
    const { items } = await this.ruleItems(rule, limit);
    return items.map((item) => ({
      id: item.id,
      type: item.type,
      title: item.titleAr || item.title,
      year: item.releaseDate ? new Date(item.releaseDate).getUTCFullYear() : null,
      rating: item.rating ?? null,
    }));
  }

  // Shared by list() and fullItems() below - maps a CUSTOM section's stored, position-ordered items
  // (already fetched as part of the section row) to real movie/show summaries, capped at `limit`.
  private async customItems(
    storedItems: Array<{ movieId: string | null; showId: string | null }>,
    limit: number,
    available = false,
  ): Promise<FeaturedItemDto[]> {
    // With "available only", the whole hand-picked list is read and the first `limit` available
    // ones kept - the row stays full and keeps the admin's order.
    const wanted = available ? storedItems : storedItems.slice(0, limit);
    const [movies, shows] = await Promise.all([
      this.movies.byIds(wanted.flatMap((i) => (i.movieId ? [i.movieId] : []))),
      this.shows.byIds(wanted.flatMap((i) => (i.showId ? [i.showId] : []))),
    ]);
    const movieById = new Map(movies.map((m) => [m.id, m]));
    const showById = new Map(shows.map((s) => [s.id, s]));
    const items: FeaturedItemDto[] = [];
    for (const entry of wanted) {
      const movie = entry.movieId ? movieById.get(entry.movieId) : undefined;
      const show = entry.showId ? showById.get(entry.showId) : undefined;
      if (movie) items.push({ ...movie, type: 'movie' });
      else if (show) items.push({ ...show, type: 'show' });
    }
    if (!available) return items;
    return items
      .filter(
        (item) =>
          item.hasSourceMatch === true ||
          ('hasPlayableStream' in item && item.hasPlayableStream === true),
      )
      .slice(0, limit);
  }

  async topTenSectionId(): Promise<string | null> {
    const row = await this.prismaService.client.setting.findUnique({
      where: { key: TOP_TEN_SECTION_SETTING },
    });
    return row?.value || null;
  }

  // What the app shows as "Top 10" by itself (see fetchMovies in the app) - the admin's starting
  // point when they take the row over.
  async automaticTopTen(): Promise<string[]> {
    const { items } = await this.movies.list({ sort: 'popularity', limit: 30, available: true });
    return items
      .filter((m) => m.artwork?.poster && !m.comingSoon)
      .slice(0, TOP_TEN_ITEMS)
      .map((m) => m.id);
  }

  // `withTopTen`: app versions that know the admin's "Top 10" row ask for it. Older ones never get
  // it - they would draw it as one more ordinary row next to their own.
  async list(available = false, withTopTen = false): Promise<HomeSectionDto[]> {
    const topTenId = await this.topTenSectionId();
    const sections = await this.prismaService.client.homeSection.findMany({
      where: topTenId
        ? withTopTen
          ? { OR: [{ isVisible: true }, { id: topTenId }] }
          : { isVisible: true, id: { not: topTenId } }
        : { isVisible: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: { items: { orderBy: { position: 'asc' } } },
    });

    const result: HomeSectionDto[] = [];
    for (const section of sections) {
      if (section.id === topTenId) {
        result.push({
          id: section.id,
          kind: section.kind,
          titleAr: section.titleAr,
          titleEn: section.titleEn,
          items: section.isVisible
            ? await this.customItems(section.items, TOP_TEN_ITEMS, available)
            : [],
          hasMore: false,
          topTen: true,
        });
        continue;
      }
      if (section.kind === 'RULE') {
        const { items, hasMore } = await this.ruleItems(
          parseSectionRule(section.rule),
          section.maxItems,
          available,
        );
        result.push({
          id: section.id,
          kind: 'RULE',
          titleAr: section.titleAr,
          titleEn: section.titleEn,
          items,
          hasMore,
        });
        continue;
      }
      if (section.kind !== 'CUSTOM') {
        result.push({
          id: section.id,
          kind: section.kind,
          titleAr: section.titleAr,
          titleEn: section.titleEn,
          items: null,
          hasMore: false,
        });
        continue;
      }
      const items = await this.customItems(section.items, section.maxItems, available);
      result.push({
        id: section.id,
        kind: 'CUSTOM',
        titleAr: section.titleAr,
        titleEn: section.titleEn,
        items,
        hasMore: section.items.length > section.maxItems,
      });
    }
    return result;
  }

  // The section the admin chose to feed the slider, if any (it may be hidden from the home rows).
  async heroSectionId(): Promise<string | null> {
    const row = await this.prismaService.client.setting.findUnique({
      where: { key: HERO_SECTION_SETTING },
    });
    return row?.value || null;
  }

  // The slider's titles from that section - only ones that play (a slider title that can't be
  // watched is worse than the fallback). Null when no section is set, it's gone, or nothing in it
  // plays: the caller then falls back to the usual banner picks.
  async heroItems(): Promise<FeaturedItemDto[] | null> {
    const id = await this.heroSectionId();
    if (!id) return null;
    const items = await this.fullItems(id, HERO_SECTION_ITEMS, true, true);
    return items.length > 0 ? items : null;
  }

  // Which of these titles the app counts as available (passed the source check, or has a playable
  // stream of its own) - the same test as the app's "available titles only" setting. Keys are
  // "movie:<id>" / "show:<id>".
  async availableKeys(movieIds: string[], showIds: string[]): Promise<Set<string>> {
    const [movies, shows] = await Promise.all([
      this.movies.byIds(movieIds),
      this.shows.byIds(showIds),
    ]);
    const out = new Set<string>();
    for (const m of movies) if (isAvailable(m)) out.add(`movie:${m.id}`);
    for (const sh of shows) if (isAvailable(sh)) out.add(`show:${sh.id}`);
    return out;
  }

  // The admin's look at what a row shows, for every kind - including the four built-in ones, which
  // are computed here the same way the app computes them (newest movies+series merged by date,
  // popular movies, top-rated movies, popular series). Hidden sections included.
  async adminTitles(
    id: string,
    limit: number,
  ): Promise<
    Array<{
      id: string;
      type: 'movie' | 'show';
      title: string;
      year: number | null;
      rating: number | null;
      status: string | null;
      poster: string | null;
      available: boolean;
      hasSourceMatch: boolean | null;
    }>
  > {
    const section = await this.prismaService.client.homeSection.findUnique({ where: { id } });
    if (!section) return [];
    const capped = Math.min(100, Math.max(1, limit));
    let items: FeaturedItemDto[];
    if (section.kind === 'RULE' || section.kind === 'CUSTOM') {
      items = await this.fullItems(id, capped, false, true);
    } else if (section.kind === 'RECENT') {
      const [movies, shows] = await Promise.all([
        this.movies.list({ sort: 'releaseDate', limit: capped }),
        this.shows.list({ sort: 'releaseDate', limit: capped }),
      ]);
      const dated = (x: { releaseDate?: string | null; promotedAt?: string | null }) => {
        const r = x.releaseDate ? new Date(x.releaseDate).getTime() : 0;
        const p = x.promotedAt ? new Date(x.promotedAt).getTime() : 0;
        return Math.max(r, p);
      };
      const now = Date.now();
      items = [
        ...movies.items.map((m) => ({ ...m, type: 'movie' as const })),
        ...shows.items.map((s) => ({ ...s, type: 'show' as const })),
      ]
        .filter((x) => dated(x) <= now)
        .sort((a, b) => dated(b) - dated(a))
        .slice(0, capped);
    } else if (section.kind === 'SERIES') {
      const shows = await this.shows.list({ sort: 'popularity', limit: capped });
      items = shows.items.map((s) => ({ ...s, type: 'show' as const }));
    } else {
      const movies = await this.movies.list({
        sort: section.kind === 'TOP_RATED' ? 'rating' : 'popularity',
        limit: capped,
      });
      items = movies.items.map((m) => ({ ...m, type: 'movie' as const }));
    }
    return items.map((item) => ({
      id: item.id,
      type: item.type,
      title: item.titleAr || item.title,
      year: item.releaseDate ? new Date(item.releaseDate).getUTCFullYear() : null,
      rating: item.rating ?? null,
      status: item.status ?? null,
      poster: item.artwork?.poster ?? null,
      available: isAvailable(item),
      hasSourceMatch: item.hasSourceMatch ?? null,
    }));
  }

  // The app's "View more" screen - a section's fuller list, past whatever its own maxItems normally
  // caps the home row display at. Built-in kinds (RECENT/POPULAR/TOP_RATED/SERIES) return nothing
  // here - the app already knows how to fetch those itself directly from /movies and /shows.
  async fullItems(
    id: string,
    limit: number,
    available = false,
    includeHidden = false,
  ): Promise<FeaturedItemDto[]> {
    const section = await this.prismaService.client.homeSection.findFirst({
      where: includeHidden ? { id } : { id, isVisible: true },
      include: { items: { orderBy: { position: 'asc' } } },
    });
    if (!section) return [];
    const cappedLimit = Math.min(100, Math.max(1, limit));
    if (section.kind === 'RULE') {
      const { items } = await this.ruleItems(
        parseSectionRule(section.rule),
        cappedLimit,
        available,
      );
      return items;
    }
    if (section.kind !== 'CUSTOM') return [];
    return this.customItems(section.items, cappedLimit, available);
  }
}

@ApiTags('home')
@Controller('home')
export class HomeSectionsController {
  constructor(private readonly useCases: HomeSectionsUseCases) {}

  @PublicCache()
  @Public()
  @Get('sections')
  @ApiOperation({ summary: 'Admin-managed home screen rows, in display order (visible ones only)' })
  sections(
    @Query('available') available?: string,
    @Query('topTen') topTen?: string,
  ): Promise<HomeSectionDto[]> {
    return this.useCases.list(available === 'true', topTen === 'true');
  }

  @PublicCache()
  @Public()
  @Get('sections/:id/items')
  @ApiOperation({
    summary:
      "A home row's fuller item list, past its own display cap - powers the app's View more screen",
  })
  items(
    @Param('id') id: string,
    @Query('limit') limit?: string,
    @Query('available') available?: string,
  ): Promise<FeaturedItemDto[]> {
    return this.useCases.fullItems(id, limit ? Number(limit) : 100, available === 'true');
  }
}
