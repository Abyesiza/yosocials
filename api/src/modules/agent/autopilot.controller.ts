import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentWorkspace,
  RequireRole,
  WorkspaceScoped,
} from '../workspaces/decorators/workspace.decorators.js';
import { WorkspaceRole } from '../workspaces/enums/workspace-role.enum.js';
import type { WorkspaceContext } from '../workspaces/interfaces/workspace-context.interface.js';
import { AutopilotService } from './autopilot.service.js';
import {
  AutopilotResponseDto,
  UpdateAutopilotDto,
} from './dto/autopilot.dto.js';

@ApiTags('agent')
@WorkspaceScoped()
@RequireRole(WorkspaceRole.Editor)
@Controller('workspaces/:workspaceId/agent/autopilot')
export class AutopilotController {
  constructor(private readonly autopilot: AutopilotService) {}

  @Get()
  @ApiOkResponse({ type: AutopilotResponseDto })
  get(@CurrentWorkspace() ws: WorkspaceContext): Promise<AutopilotResponseDto> {
    return this.autopilot.get(ws.workspaceId);
  }

  @Put()
  @ApiOperation({
    summary:
      'Save autopilot: AI keeps the calendar planned weeks ahead, as drafts',
  })
  @ApiOkResponse({ type: AutopilotResponseDto })
  update(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Body() dto: UpdateAutopilotDto,
  ): Promise<AutopilotResponseDto> {
    return this.autopilot.update(ws.workspaceId, dto);
  }

  @Post('run')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Fill the empty weeks now instead of at the next daily run',
  })
  @ApiOkResponse({ type: AutopilotResponseDto })
  run(@CurrentWorkspace() ws: WorkspaceContext): Promise<AutopilotResponseDto> {
    return this.autopilot.requestRun(ws.workspaceId);
  }
}
