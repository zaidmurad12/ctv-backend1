import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Patch,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import type { PrismaDatabaseClient } from '@ctv-platform/infrastructure';
import { Roles } from '../common/decorators/decorators.js';
import { PrismaService } from '../prisma/prismaService.js';
import { TmdbLookupService, type TmdbImageOption } from './infrastructure/tmdbLookupService.js';

// The admin panel's picture picker: every poster, landscape picture and logo TMDB has for a film or
// series, or for one season of a series, to choose from by clicking. A film's/series' pick is saved
// through the existing PATCH admin/movies|shows/:id (poster/backdrop/logo); a season's here.

const IMG = 'https://image.tmdb.org/t/p/';

export interface ArtworkOption {
  // What gets saved when picked (full size used by the app).
  url: string;
  // A small copy for the picker grid.
  preview: string;
  lang: string | null;
  width: number | null;
  height: number | null;
  votes: number;
  episode?: number;
}

export interface ArtworkOptions {
  posters: ArtworkOption[];
  backdrops: ArtworkOption[];
  logos: ArtworkOption[];
}

export class UpdateSeasonArtworkDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  poster?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  backdrop?: string;
}

const option =
  (size: string, previewSize: string) =>
  (i: TmdbImageOption): ArtworkOption => ({
    url: `${IMG}${size}${i.path}`,
    preview: `${IMG}${previewSize}${i.path}`,
    lang: i.lang,
    width: i.width,
    height: i.height,
    votes: i.votes,
    ...(i.episode != null ? { episode: i.episode } : {}),
  });

@Injectable()
export class ArtworkAdminService {
  private readonly prisma: PrismaDatabaseClient;

  constructor(
    prismaService: PrismaService,
    private readonly lookup: TmdbLookupService,
  ) {
    this.prisma = prismaService.client;
  }

  async forTitle(kind: 'movie' | 'show', id: string): Promise<ArtworkOptions> {
    const row =
      kind === 'movie'
        ? await this.prisma.movie.findUnique({ where: { id }, select: { tmdbId: true } })
        : await this.prisma.tVShow.findUnique({ where: { id }, select: { tmdbId: true } });
    if (!row) throw new NotFoundException();
    if (!row.tmdbId) throw new BadRequestException('This title has no TMDB id');
    const found = await this.lookup.images(kind === 'movie' ? 'movie' : 'tv', row.tmdbId);
    return this.map(found);
  }

  async forSeason(seasonId: string): Promise<ArtworkOptions> {
    const season = await this.prisma.season.findUnique({
      where: { id: seasonId },
      select: {
        seasonNumber: true,
        show: { select: { tmdbId: true, seasonLayoutCustom: true } },
        episodes: {
          take: 1,
          orderBy: { episodeNumber: 'asc' },
          select: { providers: { select: { externalId: true } } },
        },
      },
    });
    if (!season) throw new NotFoundException();
    const tmdbId = season.show.tmdbId;
    if (!tmdbId) throw new BadRequestException('This series has no TMDB id');
    // A hand-split series: the part's TMDB season, from its first episode's link ("<id>-S<n>E<m>").
    let number: number | null = season.seasonNumber;
    if (season.show.seasonLayoutCustom) {
      const link = season.episodes[0]?.providers
        .map((p) => p.externalId ?? '')
        .find((x) => x.startsWith(`${tmdbId}-S`));
      const match = link ? /-S(\d+)E\d+$/.exec(link) : null;
      number = match ? Number(match[1]) : null;
    }
    if (number == null) throw new BadRequestException('No TMDB season for this part');
    return this.map(await this.lookup.images('tv', tmdbId, number));
  }

  async updateSeason(seasonId: string, dto: UpdateSeasonArtworkDto): Promise<void> {
    const data: { poster?: string | null; backdrop?: string | null } = {};
    if (dto.poster !== undefined) data.poster = dto.poster.trim() || null;
    if (dto.backdrop !== undefined) data.backdrop = dto.backdrop.trim() || null;
    if (!Object.keys(data).length) return;
    const updated = await this.prisma.season.updateMany({ where: { id: seasonId }, data });
    if (!updated.count) throw new NotFoundException();
  }

  private map(found: Record<'posters' | 'backdrops' | 'logos', TmdbImageOption[]>): ArtworkOptions {
    return {
      posters: found.posters.map(option('w500', 'w185')),
      backdrops: found.backdrops.map(option('w1280', 'w300')),
      logos: found.logos.map(option('w500', 'w300')),
    };
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('admin')
export class ArtworkAdminController {
  constructor(private readonly service: ArtworkAdminService) {}

  @Get('movies/:id/artwork-options')
  @ApiOperation({ summary: 'Every poster/backdrop/logo TMDB has for a film (the picture picker)' })
  movieOptions(@Param('id') id: string): Promise<ArtworkOptions> {
    return this.service.forTitle('movie', id);
  }

  @Get('shows/:id/artwork-options')
  @ApiOperation({
    summary: 'Every poster/backdrop/logo TMDB has for a series (the picture picker)',
  })
  showOptions(@Param('id') id: string): Promise<ArtworkOptions> {
    return this.service.forTitle('show', id);
  }

  @Get('seasons/:id/artwork-options')
  @ApiOperation({ summary: "A season's posters, its episodes' stills and the series' backdrops" })
  seasonOptions(@Param('id') id: string): Promise<ArtworkOptions> {
    return this.service.forSeason(id);
  }

  @Patch('seasons/:id/artwork')
  @ApiOperation({ summary: "Set a season's poster and/or landscape picture" })
  async updateSeason(
    @Param('id') id: string,
    @Body() dto: UpdateSeasonArtworkDto,
  ): Promise<{ ok: true }> {
    await this.service.updateSeason(id, dto);
    return { ok: true };
  }
}
