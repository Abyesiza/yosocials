import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import type { EnvironmentVariables } from '../../config/env.validation.js';
import { RecordVisitDto } from './dto/admin.dto.js';
import { VisitsService } from './visits.service.js';

/**
 * Page views, sent by the web app's server (it knows the visitor's IP and
 * country). With VISITS_INGEST_KEY set, only callers with the key count.
 */
@ApiExcludeController()
@Public()
@Controller('visits')
export class VisitsController {
  private readonly key?: string;

  constructor(
    private readonly visits: VisitsService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.key = config.get('VISITS_INGEST_KEY', { infer: true }) || undefined;
  }

  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  async record(
    @Body() dto: RecordVisitDto,
    @Headers('x-visit-key') key?: string,
    @Headers('x-visitor-ip') ip?: string,
    @Headers('x-visitor-ua') userAgent?: string,
    @Headers('x-visitor-country') country?: string,
    @Headers('x-visitor-signed-in') signedIn?: string,
    @Headers('x-visitor-host') host?: string,
  ): Promise<void> {
    if (this.key && key !== this.key) throw new UnauthorizedException();
    await this.visits.record({
      path: dto.path,
      referrer: dto.referrer,
      ip,
      userAgent,
      country: country?.toUpperCase(),
      signedIn: signedIn === '1',
      host,
    });
  }
}
