import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentWorkspace,
  RequireRole,
  WorkspaceScoped,
} from '../workspaces/decorators/workspace.decorators.js';
import { WorkspaceRole } from '../workspaces/enums/workspace-role.enum.js';
import type { WorkspaceContext } from '../workspaces/interfaces/workspace-context.interface.js';
import { AnalyticsService } from './analytics.service.js';
import { AudienceService, type AudienceReport } from './audience.service.js';
import {
  MetricPointDto,
  OverviewQueryDto,
  OverviewResponseDto,
  RefreshResponseDto,
} from './dto/analytics.dto.js';

@ApiTags('analytics')
@WorkspaceScoped()
@Controller('workspaces/:workspaceId/analytics')
export class AnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly audience: AudienceService,
  ) {}

  @Get('overview')
  @ApiOkResponse({ type: OverviewResponseDto })
  overview(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Query() query: OverviewQueryDto,
  ): Promise<OverviewResponseDto> {
    return this.analytics.overview(ws.workspaceId, query.days);
  }

  @Get('trend')
  @ApiOperation({
    summary:
      'Per day: posts published, and the engagement and views they collected',
  })
  trend(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Query() query: OverviewQueryDto,
  ) {
    return this.analytics.trend(ws.workspaceId, query.days);
  }

  @Get('audience')
  @ApiOperation({
    summary:
      'Followers, following and posts per account, with the change over the period and a daily series',
  })
  audienceReport(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Query() query: OverviewQueryDto,
  ): Promise<AudienceReport> {
    return this.audience.report(ws.workspaceId, query.days);
  }

  @Get('targets/:targetId/history')
  @ApiOkResponse({ type: [MetricPointDto] })
  history(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('targetId', ParseUUIDPipe) targetId: string,
  ): Promise<MetricPointDto[]> {
    return this.analytics.history(ws.workspaceId, targetId);
  }

  @Post('refresh')
  @RequireRole(WorkspaceRole.Editor)
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: RefreshResponseDto })
  async refresh(
    @CurrentWorkspace() ws: WorkspaceContext,
  ): Promise<RefreshResponseDto> {
    const captured = await this.analytics.collectDue(ws.workspaceId);
    const accounts = await this.audience.collectDue(ws.workspaceId);
    return { captured, accounts };
  }
}
