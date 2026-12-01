import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  type OnModuleInit,
  PayloadTooLargeException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prismaService.js';

// TV app accounts ("Viewer"): a username and a 4-digit PIN, nothing else. Separate from the admin
// panel's User/Role tables on purpose - a viewer can never reach anything but its own saved data.
// The account holds one JSON document per viewer: My List, watch history, resume points and watched
// episodes, written by the TV (see CinemanaTVRN src/accountSync.ts) so they come back on another TV
// or after a reinstall.
//
// A 4-digit PIN has only 10,000 values, so wrong PINs lock the account for a while (and the routes
// are throttled per IP on top).
//
// This database is changed by hand (no migrations - see PrismaService), so the two tables are
// created here with raw SQL when the service starts.

const USERNAME_RE = /^[\p{L}\p{N}_.-]{3,24}$/u;
const PIN_RE = /^\d{4}$/;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
// The TV trims what it sends (slim titles, capped lists); this only stops abuse.
const MAX_DATA_BYTES = 300_000;

interface ViewerRow {
  id: string;
  username: string;
  pinHash: string;
  failedAttempts: number;
  lockedUntil: Date | null;
}

export interface ViewerSession {
  token: string;
  username: string;
}

@Injectable()
export class ViewerService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    const db = this.prisma.client;
    await db.$executeRawUnsafe(`
      create table if not exists "Viewer" (
        "id" text primary key,
        "username" varchar(40) not null unique,
        "pinHash" varchar(200) not null,
        "failedAttempts" integer not null default 0,
        "lockedUntil" timestamp(3),
        "data" jsonb,
        "dataUpdatedAt" timestamp(3),
        "createdAt" timestamp(3) not null default now()
      )`);
    await db.$executeRawUnsafe(`
      create table if not exists "ViewerSession" (
        "tokenHash" varchar(64) primary key,
        "viewerId" text not null references "Viewer"("id") on delete cascade,
        "createdAt" timestamp(3) not null default now(),
        "lastUsedAt" timestamp(3)
      )`);
    await db.$executeRawUnsafe(
      `create index if not exists "ViewerSession_viewerId_idx" on "ViewerSession"("viewerId")`,
    );
  }

  private normalize(username: unknown): string {
    const name = typeof username === 'string' ? username.trim().toLowerCase() : '';
    if (!USERNAME_RE.test(name)) throw new BadRequestException('INVALID_USERNAME');
    return name;
  }

  private checkPin(pin: unknown): string {
    if (typeof pin !== 'string' || !PIN_RE.test(pin)) throw new BadRequestException('INVALID_PIN');
    return pin;
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private async newSession(viewerId: string, username: string): Promise<ViewerSession> {
    const token = randomBytes(32).toString('hex');
    await this.prisma.client.$executeRaw`
      insert into "ViewerSession" ("tokenHash", "viewerId") values (${this.hashToken(token)}, ${viewerId})`;
    return { token, username };
  }

  async register(username: unknown, pin: unknown): Promise<ViewerSession> {
    const name = this.normalize(username);
    const pinHash = await bcrypt.hash(this.checkPin(pin), 10);
    const id = randomUUID();
    const inserted = await this.prisma.client.$executeRaw`
      insert into "Viewer" ("id", "username", "pinHash") values (${id}, ${name}, ${pinHash})
      on conflict ("username") do nothing`;
    if (inserted === 0) throw new ConflictException('USERNAME_TAKEN');
    return this.newSession(id, name);
  }

  async login(username: unknown, pin: unknown): Promise<ViewerSession> {
    const name = this.normalize(username);
    const plainPin = this.checkPin(pin);
    const rows = await this.prisma.client.$queryRaw<ViewerRow[]>`
      select "id", "username", "pinHash", "failedAttempts", "lockedUntil" from "Viewer" where "username" = ${name}`;
    const viewer = rows[0];
    if (!viewer) throw new UnauthorizedException('WRONG_LOGIN');
    if (viewer.lockedUntil && viewer.lockedUntil.getTime() > Date.now()) {
      throw new HttpException('LOCKED', 423);
    }
    if (!(await bcrypt.compare(plainPin, viewer.pinHash))) {
      const failed = viewer.failedAttempts + 1;
      if (failed >= MAX_FAILED) {
        const lockUntil = new Date(Date.now() + LOCK_MINUTES * 60_000);
        await this.prisma.client.$executeRaw`
          update "Viewer" set "failedAttempts" = 0, "lockedUntil" = ${lockUntil} where "id" = ${viewer.id}`;
        throw new HttpException('LOCKED', 423);
      }
      await this.prisma.client.$executeRaw`
        update "Viewer" set "failedAttempts" = ${failed} where "id" = ${viewer.id}`;
      throw new UnauthorizedException('WRONG_LOGIN');
    }
    await this.prisma.client.$executeRaw`
      update "Viewer" set "failedAttempts" = 0, "lockedUntil" = null where "id" = ${viewer.id}`;
    return this.newSession(viewer.id, viewer.username);
  }

  async viewerIdFor(token: unknown): Promise<string> {
    if (typeof token !== 'string' || token.length < 32 || token.length > 128) {
      throw new UnauthorizedException('NO_SESSION');
    }
    const rows = await this.prisma.client.$queryRaw<Array<{ viewerId: string }>>`
      update "ViewerSession" set "lastUsedAt" = now() where "tokenHash" = ${this.hashToken(token)}
      returning "viewerId"`;
    if (!rows[0]) throw new UnauthorizedException('NO_SESSION');
    return rows[0].viewerId;
  }

  async logout(token: unknown): Promise<void> {
    if (typeof token !== 'string') return;
    await this.prisma.client.$executeRaw`
      delete from "ViewerSession" where "tokenHash" = ${this.hashToken(token)}`;
  }

  async getData(token: unknown): Promise<{ data: unknown; updatedAt: string | null }> {
    const id = await this.viewerIdFor(token);
    const rows = await this.prisma.client.$queryRaw<
      Array<{ data: unknown; dataUpdatedAt: Date | null }>
    >`
      select "data", "dataUpdatedAt" from "Viewer" where "id" = ${id}`;
    const row = rows[0];
    return {
      data: row?.data ?? null,
      updatedAt: row?.dataUpdatedAt ? row.dataUpdatedAt.toISOString() : null,
    };
  }

  async putData(token: unknown, data: unknown): Promise<{ updatedAt: string }> {
    const id = await this.viewerIdFor(token);
    if (!data || typeof data !== 'object' || Array.isArray(data))
      throw new BadRequestException('INVALID_DATA');
    const json = JSON.stringify(data);
    if (Buffer.byteLength(json) > MAX_DATA_BYTES)
      throw new PayloadTooLargeException('DATA_TOO_LARGE');
    const rows = await this.prisma.client.$queryRaw<Array<{ dataUpdatedAt: Date }>>`
      update "Viewer" set "data" = ${json}::jsonb, "dataUpdatedAt" = now() where "id" = ${id}
      returning "dataUpdatedAt"`;
    return { updatedAt: rows[0].dataUpdatedAt.toISOString() };
  }
}
