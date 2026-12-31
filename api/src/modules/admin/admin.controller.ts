import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ReplyDto,
  TicketListQueryDto,
  TicketStatusDto,
} from '../support/dto/support.dto.js';
import { SupportService } from '../support/support.service.js';
import type { User } from '../users/entities/user.entity.js';
import { AdminService } from './admin.service.js';
import {
  AdminDaysQueryDto,
  AdminListQueryDto,
  SetRoleDto,
} from './dto/admin.dto.js';
import { PlatformAdminOnly, SuperAdminOnly } from './platform-admin.guard.js';

/** The Aby Socials admin dashboard: platform-wide numbers, people and support. */
@ApiTags('admin')
@PlatformAdminOnly()
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly support: SupportService,
  ) {}

  @Get('overview')
  @ApiOperation({
    summary: 'Users, visits, posts, accounts and tickets across all workspaces',
  })
  overview(@Query() query: AdminDaysQueryDto) {
    return this.admin.overview(query.days);
  }

  @Get('users')
  users(@Query() query: AdminListQueryDto) {
    return this.admin.listUsers(query);
  }

  @Patch('users/:id/role')
  @SuperAdminOnly()
  @ApiOperation({
    summary: 'Make someone an admin, or a user again (super admin only)',
  })
  setRole(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetRoleDto) {
    return this.admin.setRole(id, dto.role);
  }

  @Get('workspaces')
  workspaces(@Query() query: AdminListQueryDto) {
    return this.admin.listWorkspaces(query);
  }

  @Get('tickets')
  tickets(@Query() query: TicketListQueryDto) {
    return this.support.list(query);
  }

  @Get('tickets/:id')
  ticket(@Param('id', ParseUUIDPipe) id: string) {
    return this.support.detail(id, {});
  }

  @Post('tickets/:id/replies')
  reply(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplyDto,
  ) {
    return this.support.reply(id, user.id, dto.body, true);
  }

  @Patch('tickets/:id/status')
  status(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TicketStatusDto) {
    return this.support.setStatus(id, dto.status, {});
  }
}
