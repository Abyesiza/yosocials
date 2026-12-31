import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentWorkspace,
  RequireRole,
  WorkspaceScoped,
} from '../../workspaces/decorators/workspace.decorators.js';
import { WorkspaceRole } from '../../workspaces/enums/workspace-role.enum.js';
import type { WorkspaceContext } from '../../workspaces/interfaces/workspace-context.interface.js';
import { RespondCollabDto, TikTokTracksQueryDto } from './tiktok.dto.js';
import { TikTokService } from './tiktok.service.js';

@ApiTags('tiktok')
@WorkspaceScoped()
@Controller('workspaces/:workspaceId/tiktok')
export class TikTokController {
  constructor(private readonly tiktok: TikTokService) {}

  @Get('music')
  @RequireRole(WorkspaceRole.Editor)
  @ApiOperation({
    summary:
      'Popular Commercial Music Library tracks to add to a direct video post',
  })
  tracks(@Query() query: TikTokTracksQueryDto) {
    return this.tiktok.tracks(query);
  }

  @Get('accounts/:accountId/stats')
  @ApiOperation({ summary: 'Followers, likes and videos on TikTok, live' })
  stats(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('accountId', ParseUUIDPipe) accountId: string,
  ) {
    return this.tiktok.stats(ws.workspaceId, accountId);
  }

  @Get('accounts/:accountId/collab/usernames/:username')
  @RequireRole(WorkspaceRole.Editor)
  @ApiOperation({ summary: 'Whether a TikTok username can be invited' })
  username(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('username') username: string,
  ) {
    return this.tiktok.usernameExists(ws.workspaceId, accountId, username);
  }

  @Get('accounts/:accountId/collab/videos/:itemId/invitees')
  @ApiOperation({ summary: 'How each creator answered a collab invitation' })
  invitees(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('itemId') itemId: string,
  ) {
    return this.tiktok.invitees(ws.workspaceId, accountId, itemId);
  }

  @Get('accounts/:accountId/collab/invitations')
  @ApiOperation({ summary: 'Collab invitations this account received' })
  invitations(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('accountId', ParseUUIDPipe) accountId: string,
  ) {
    return this.tiktok.invitations(ws.workspaceId, accountId);
  }

  @Post('accounts/:accountId/collab/invitations/:itemId/respond')
  @RequireRole(WorkspaceRole.Editor)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accept or decline a collab invitation' })
  respond(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('itemId') itemId: string,
    @Body() dto: RespondCollabDto,
  ) {
    return this.tiktok.respond(ws.workspaceId, accountId, itemId, dto.accept);
  }

  @Get('accounts/:accountId/collab/posts')
  @ApiOperation({
    summary: 'Public collab videos this account started or joined',
  })
  posts(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('accountId', ParseUUIDPipe) accountId: string,
  ) {
    return this.tiktok.collabPosts(ws.workspaceId, accountId);
  }

  @Post('accounts/:accountId/collab/posts/:itemId/leave')
  @RequireRole(WorkspaceRole.Editor)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Leave a collab this account joined' })
  async leave(
    @CurrentWorkspace() ws: WorkspaceContext,
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('itemId') itemId: string,
  ): Promise<void> {
    await this.tiktok.leave(ws.workspaceId, accountId, itemId);
  }
}
