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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { User } from '../users/entities/user.entity.js';
import {
  OpenTicketDto,
  ReplyDto,
  TicketListQueryDto,
} from './dto/support.dto.js';
import { SupportService } from './support.service.js';

/** The signed-in person's own support tickets. */
@ApiTags('support')
@ApiBearerAuth()
@Controller('support/tickets')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post()
  @ApiOperation({ summary: 'Open a support ticket' })
  open(@CurrentUser() user: User, @Body() dto: OpenTicketDto) {
    return this.support.open(user.id, dto);
  }

  @Get()
  list(@CurrentUser() user: User, @Query() query: TicketListQueryDto) {
    return this.support.list({
      userId: user.id,
      status: query.status,
      limit: query.limit,
      offset: query.offset,
    });
  }

  @Get(':id')
  detail(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.support.detail(id, { userId: user.id });
  }

  @Post(':id/replies')
  reply(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplyDto,
  ) {
    return this.support.reply(id, user.id, dto.body, false);
  }

  @Patch(':id/close')
  close(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.support.setStatus(id, 'closed', { userId: user.id });
  }
}
