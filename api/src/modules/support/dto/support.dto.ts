import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  TICKET_CATEGORIES,
  TICKET_STATUSES,
  type TicketCategory,
  type TicketStatus,
} from '../entities/support-ticket.entity.js';

export class OpenTicketDto {
  @ApiProperty()
  @IsString({ message: 'Add a short subject' })
  @MinLength(3, { message: 'Use at least 3 characters for the subject' })
  @MaxLength(200, { message: 'Use 200 characters or fewer for the subject' })
  subject: string;

  @ApiProperty({ enum: TICKET_CATEGORIES })
  @IsIn(TICKET_CATEGORIES, { message: 'Choose what this is about' })
  category: TicketCategory;

  @ApiProperty()
  @IsString({ message: 'Tell us what happened' })
  @MinLength(10, { message: 'Tell us a bit more: at least 10 characters' })
  @MaxLength(5000, { message: 'Use 5000 characters or fewer' })
  body: string;
}

export class ReplyDto {
  @ApiProperty()
  @IsString({ message: 'Write a reply' })
  @MinLength(1, { message: 'Write a reply' })
  @MaxLength(5000, { message: 'Use 5000 characters or fewer' })
  body: string;
}

export class TicketStatusDto {
  @ApiProperty({ enum: TICKET_STATUSES })
  @IsIn(TICKET_STATUSES, { message: 'Choose a status' })
  status: TicketStatus;
}

export class TicketListQueryDto {
  @ApiPropertyOptional({ enum: TICKET_STATUSES })
  @IsOptional()
  @IsIn(TICKET_STATUSES)
  status?: TicketStatus;

  @ApiPropertyOptional({ default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset = 0;
}
