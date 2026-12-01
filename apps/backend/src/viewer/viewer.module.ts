import { Module } from '@nestjs/common';
import { ViewerController } from './viewer.controller.js';
import { ViewerService } from './viewer.service.js';

@Module({ controllers: [ViewerController], providers: [ViewerService] })
export class ViewerModule {}
