// Columns and tables for a season's own pictures and cast/crew (see Season.backdrop/extrasAt and
// SeasonCastMember/SeasonCrewMember in prisma/schema.prisma). This database has no migrations: they
// are created here at startup when missing - the same statements as prisma/season-extras.mjs's
// ensureSeasonExtrasSchema, which the import jobs run too (whichever runs first).
export const SEASON_EXTRAS_SCHEMA_SQL = [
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
  // When the show's seasons last got their series pictures (prisma/season-extras.mjs assignSeasonBackdrops).
  `alter table "TVShow" add column if not exists "seasonArtAt" timestamp(3)`,
];
