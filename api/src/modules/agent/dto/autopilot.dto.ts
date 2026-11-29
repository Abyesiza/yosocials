import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { Autopilot } from '../entities/autopilot.entity.js';

export class UpdateAutopilotDto {
  @ApiProperty()
  @IsBoolean()
  enabled: boolean;

  @ApiProperty({
    example:
      'We run a budgeting app for young professionals. Mix tips, product updates and community stories.',
  })
  @IsString({
    message: 'Describe what to post about in at least 10 characters',
  })
  @MinLength(10, {
    message: 'Describe what to post about in at least 10 characters',
  })
  @MaxLength(4000, { message: 'Keep the brief to 4,000 characters or fewer' })
  brief: string;

  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray({ message: 'Choose at least one account' })
  @ArrayMinSize(1, { message: 'Choose at least one account' })
  @ArrayMaxSize(20, { message: 'Choose up to 20 accounts' })
  @IsUUID('all', { each: true, message: 'Choose accounts from the list' })
  accountIds: string[];

  @ApiProperty({ minimum: 1, maximum: 21 })
  @Type(() => Number)
  @IsInt({ message: 'Choose between 1 and 21 posts a week' })
  @Min(1, { message: 'Choose between 1 and 21 posts a week' })
  @Max(21, { message: 'Choose between 1 and 21 posts a week' })
  postsPerWeekPerAccount: number;

  @ApiProperty({
    minimum: 1,
    maximum: 8,
    description: 'How far ahead to keep planned',
  })
  @Type(() => Number)
  @IsInt({ message: 'Plan between 1 and 8 weeks ahead' })
  @Min(1, { message: 'Plan between 1 and 8 weeks ahead' })
  @Max(8, { message: 'Plan between 1 and 8 weeks ahead' })
  weeksAhead: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  useTrends = true;
}

export class AutopilotResponseDto {
  @ApiProperty({ description: 'False until someone saves the settings' })
  configured: boolean;

  @ApiProperty() enabled: boolean;
  @ApiProperty() brief: string;
  @ApiProperty({ type: [String] }) accountIds: string[];
  @ApiProperty() postsPerWeekPerAccount: number;
  @ApiProperty() weeksAhead: number;
  @ApiProperty() useTrends: boolean;

  @ApiProperty({ description: 'A run is going right now' })
  running: boolean;

  @ApiPropertyOptional({ nullable: true }) lastRunAt: Date | null;
  @ApiPropertyOptional({ nullable: true }) lastRunPosts: number | null;
  @ApiPropertyOptional({ nullable: true }) lastError: string | null;

  @ApiProperty({
    description:
      'Runs happen in the background (Inngest). When false, "Run now" waits for the run to finish.',
  })
  background: boolean;

  static from(
    pilot: Autopilot | null,
    options: { running: boolean; background: boolean },
  ): AutopilotResponseDto {
    return {
      configured: pilot !== null,
      enabled: pilot?.enabled ?? false,
      brief: pilot?.brief ?? '',
      accountIds: pilot?.accountIds ?? [],
      postsPerWeekPerAccount: pilot?.postsPerWeekPerAccount ?? 4,
      weeksAhead: pilot?.weeksAhead ?? 5,
      useTrends: pilot?.useTrends ?? true,
      lastRunAt: pilot?.lastRunAt ?? null,
      lastRunPosts: pilot?.lastRunPosts ?? null,
      lastError: pilot?.lastError ?? null,
      ...options,
    };
  }
}
