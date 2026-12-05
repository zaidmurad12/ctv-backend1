import { Body, Controller, Get, HttpCode, Logger, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Public } from '../common/decorators/decorators.js';
import { PrismaService } from '../prisma/prismaService.js';
import {
  LATEST_APK_EXTERNAL_URL,
  LATEST_APK_FILENAME,
  LATEST_NOTES_AR,
  LATEST_NOTES_EN,
  LATEST_VERSION_CODE,
  LATEST_VERSION_NAME,
} from './appVersion.js';

// What the Android TV app's own Settings screen checks against to offer an in-app update, and
// where it downloads the APK from - see appVersion.ts's own comment for how a new release
// actually gets published here.
@ApiTags('app')
@Controller('app')
export class AppUpdateController {
  private readonly logger = new Logger('AppCrashReport');

  constructor(private readonly prismaService: PrismaService) {}

  @Public()
  @Get('version')
  @ApiOperation({ summary: 'Latest CinemanaTVRN release available for in-app update' })
  version(@Req() req: Request) {
    // Built from the request itself (not a hardcoded domain) so this keeps working unchanged
    // across environments/redeploys under a different host - used only when
    // LATEST_APK_EXTERNAL_URL is empty (see its own comment on why it currently isn't).
    const origin = `${req.protocol}://${req.get('host')}`;
    return {
      versionCode: LATEST_VERSION_CODE,
      versionName: LATEST_VERSION_NAME,
      url: LATEST_APK_EXTERNAL_URL || `${origin}/downloads/${LATEST_APK_FILENAME}`,
      notesAr: LATEST_NOTES_AR,
      notesEn: LATEST_NOTES_EN,
    };
  }

  // Crash/exit reports from the TV app (see src/crashReporter.ts there): a fatal JS error, or
  // Android's own recorded reason for a previous process exit (crash, native crash, low-memory
  // kill, ANR). Only ever written to the service log - read them with
  //   gcloud logging read 'textPayload:"AppCrashReport"'
  // Every field is trimmed to a fixed size, so this can't be used to push large payloads.
  @Public()
  @Post('crash-report')
  @HttpCode(204)
  @ApiOperation({ summary: 'Crash/exit report from the TV app (logged only)' })
  crashReport(@Body() body: unknown): void {
    const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const str = (value: unknown, max: number) =>
      (typeof value === 'string' ? value : value == null ? '' : String(value)).slice(0, max);
    const report = {
      kind: str(input.kind, 40),
      version: str(input.version, 40),
      device: str(input.device, 120),
      android: str(input.android, 20),
      message: str(input.message, 500),
      detail: str(input.detail, 4000),
    };
    this.logger.warn(JSON.stringify(report));
    void this.keepReport({ ...report, at: new Date().toISOString() });
  }

  // The most recent reports, newest first - the service log isn't reachable from outside, so the
  // last CRASH_KEEP reports are also kept in the Setting table to be read back here. Only what the
  // app sends (kind, app version, TV model, Android version, message, stack) - nothing about users.
  @Public()
  @Get('crash-reports')
  @ApiOperation({ summary: 'Recent crash/exit reports from the TV app' })
  async crashReports() {
    const row = await this.prismaService.client.setting.findUnique({ where: { key: CRASH_KEY } });
    return row ? (JSON.parse(row.value) as unknown[]) : [];
  }

  private async keepReport(report: Record<string, string>): Promise<void> {
    try {
      const row = await this.prismaService.client.setting.findUnique({ where: { key: CRASH_KEY } });
      const list = row ? (JSON.parse(row.value) as unknown[]) : [];
      const value = JSON.stringify([report, ...list].slice(0, CRASH_KEEP));
      await this.prismaService.client.setting.upsert({
        where: { key: CRASH_KEY },
        create: { key: CRASH_KEY, value, type: 'JSON' },
        update: { value },
      });
    } catch (error) {
      this.logger.error(`could not keep crash report: ${String(error)}`);
    }
  }
}

const CRASH_KEY = 'app_crash_reports';
const CRASH_KEEP = 100;
