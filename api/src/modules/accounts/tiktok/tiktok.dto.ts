import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, Matches } from 'class-validator';
import { TIKTOK_GENRE_VALUES } from '../../integrations/providers/tiktok/tiktok-genres.js';
import {
  TIKTOK_DATE_RANGES,
  type TikTokDateRange,
} from '../../integrations/providers/tiktok/tiktok-music.js';

export class TikTokTracksQueryDto {
  @ApiPropertyOptional({ default: 'ALL' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.toUpperCase().replace(/ /g, '_') : value,
  )
  @IsIn([...TIKTOK_GENRE_VALUES], { message: 'Choose a genre from the list' })
  genre: string = 'ALL';

  @ApiPropertyOptional({
    default: 'US',
    description: 'ISO 3166-1 alpha-2, or ALL',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.toUpperCase() : value,
  )
  @Matches(/^([A-Z]{2}|ALL)$/, { message: 'Choose a country or region' })
  countryCode: string = 'US';

  @ApiPropertyOptional({ enum: TIKTOK_DATE_RANGES, default: '7DAY' })
  @IsOptional()
  @IsIn(TIKTOK_DATE_RANGES, { message: 'Choose a time window' })
  dateRange: TikTokDateRange = '7DAY';
}

export class RespondCollabDto {
  @ApiProperty({ description: 'true to accept, false to decline' })
  @IsBoolean()
  accept: boolean;
}
