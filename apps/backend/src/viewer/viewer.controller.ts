import { Body, Controller, Get, Headers, HttpCode, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../common/decorators/decorators.js';
import { ViewerService } from './viewer.service.js';

// The TV app's own accounts (see ViewerService). Public routes as far as the admin JWT guard goes -
// the viewer's session token travels in its own header and is checked by the service.
const LOGIN_THROTTLE = { default: { limit: 10, ttl: 60_000 } };

type Payload = Record<string, unknown> | undefined;

@ApiTags('viewer')
@Public()
@Controller('viewer')
export class ViewerController {
  constructor(private readonly viewers: ViewerService) {}

  @Post('register')
  @HttpCode(200)
  @Throttle(LOGIN_THROTTLE)
  @ApiOperation({ summary: 'Create a TV app account (username + 4-digit PIN)' })
  register(@Body() body: unknown) {
    const b = body as Payload;
    return this.viewers.register(b?.username, b?.pin);
  }

  @Post('login')
  @HttpCode(200)
  @Throttle(LOGIN_THROTTLE)
  @ApiOperation({ summary: 'Sign in to a TV app account' })
  login(@Body() body: unknown) {
    const b = body as Payload;
    return this.viewers.login(b?.username, b?.pin);
  }

  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'End this TV session' })
  async logout(@Headers('x-viewer-token') token?: string): Promise<void> {
    await this.viewers.logout(token);
  }

  @Get('data')
  @ApiOperation({ summary: "The account's saved lists (My List, history, resume points)" })
  getData(@Headers('x-viewer-token') token?: string) {
    return this.viewers.getData(token);
  }

  @Put('data')
  @ApiOperation({ summary: "Replace the account's saved lists" })
  putData(@Headers('x-viewer-token') token: string | undefined, @Body() body: unknown) {
    return this.viewers.putData(token, (body as Payload)?.data);
  }
}
