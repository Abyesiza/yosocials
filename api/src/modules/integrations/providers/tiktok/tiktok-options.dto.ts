import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type { TikTokPrivacyLevel } from './tiktok.types.js';

/** TikTok usernames: 2 to 24 letters, numbers, underscores or periods. */
export const TIKTOK_USERNAME = /^[A-Za-z0-9_.]{2,24}$/;
export const MAX_COLLAB_INVITEES = 5;

/** A Commercial Music Library clip, with what the composer shows about it. */
export class TikTokMusicDto {
  @ApiProperty({ description: 'song_clip_id from Get Popular Tracks' })
  @Matches(/^\d{1,32}$/, { message: 'Choose a track from the list' })
  clipId: string;

  @ApiProperty({ enum: ['trending', 'full'] })
  @IsIn(['trending', 'full'])
  clip: 'trending' | 'full';

  @ApiProperty() @IsString() @MaxLength(300) title: string;
  @ApiProperty() @IsString() @MaxLength(300) artist: string;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) durationSec?: number;
}

export const TIKTOK_PRIVACY_LEVELS: TikTokPrivacyLevel[] = [
  'PUBLIC_TO_EVERYONE',
  'MUTUAL_FOLLOW_FRIENDS',
  'FOLLOWER_OF_CREATOR',
  'SELF_ONLY',
];

/**
 * How a post goes out on TikTok. TikTok's content-sharing rules require the
 * creator to choose privacy and interactions themselves, so nothing here has
 * a default that turns something on.
 */
export class TikTokOptionsDto {
  @ApiProperty({
    enum: ['direct', 'inbox'],
    description:
      'direct: publish to the profile (video.publish). inbox: send as a draft the creator finishes in TikTok (video.upload).',
  })
  @IsIn(['direct', 'inbox'], {
    message: 'Choose whether to post directly or send to the TikTok inbox',
  })
  mode: 'direct' | 'inbox';

  @ApiPropertyOptional({
    enum: TIKTOK_PRIVACY_LEVELS,
    description: 'Required for direct posts',
  })
  @IsOptional()
  @IsIn(TIKTOK_PRIVACY_LEVELS, { message: 'Choose who can see this post' })
  privacyLevel?: TikTokPrivacyLevel;

  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowComment?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowDuet?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowStitch?: boolean;

  @ApiPropertyOptional({
    description: 'Promoting the creator’s own business (“Promotional content”)',
  })
  @IsOptional()
  @IsBoolean()
  brandOrganic?: boolean;

  @ApiPropertyOptional({
    description:
      'Paid partnership with a third-party brand (“Paid partnership”)',
  })
  @IsOptional()
  @IsBoolean()
  brandedContent?: boolean;

  @ApiPropertyOptional({ description: 'Label the video as AI-generated' })
  @IsOptional()
  @IsBoolean()
  isAigc?: boolean;

  @ApiPropertyOptional({
    maxLength: 90,
    description: 'Photo posts only; the post text becomes the description',
  })
  @IsOptional()
  @IsString({ message: 'Use 90 characters or fewer for the photo title' })
  @MaxLength(90, { message: 'Use 90 characters or fewer for the photo title' })
  photoTitle?: string;

  @ApiPropertyOptional({ description: 'Photo posts only' })
  @IsOptional()
  @IsBoolean()
  autoAddMusic?: boolean;

  @ApiPropertyOptional({
    description:
      'Direct video posts: the frame to use as the cover, in ms from the start',
  })
  @IsOptional()
  @IsInt({ message: 'Choose a cover frame' })
  @Min(0, { message: 'Choose a cover frame' })
  @Max(3_600_000, { message: 'Choose a cover frame' })
  coverTimestampMs?: number;

  @ApiPropertyOptional({
    description: 'Photo posts: which photo (from 0) is the cover',
  })
  @IsOptional()
  @IsInt({ message: 'Choose a cover photo' })
  @Min(0, { message: 'Choose a cover photo' })
  @Max(34, { message: 'Choose a cover photo' })
  photoCoverIndex?: number;

  @ApiPropertyOptional({
    type: TikTokMusicDto,
    description: 'Direct video posts: a Commercial Music Library track to add',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => TikTokMusicDto)
  music?: TikTokMusicDto;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Direct public video posts: up to 5 TikTok usernames to invite to collaborate (needs video.collab)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, {
    message: 'Invite at least one creator, or turn collab off',
  })
  @ArrayMaxSize(MAX_COLLAB_INVITEES, {
    message: `Invite up to ${MAX_COLLAB_INVITEES} creators`,
  })
  @ArrayUnique((u: string) => u.toLowerCase(), {
    message: 'Invite each creator once',
  })
  @Matches(TIKTOK_USERNAME, {
    each: true,
    message: 'Use TikTok usernames without the @',
  })
  collabInvitees?: string[];
}
