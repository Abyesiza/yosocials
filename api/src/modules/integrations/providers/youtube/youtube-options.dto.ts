import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export type YouTubePrivacy = 'public' | 'unlisted' | 'private';
export const YOUTUBE_PRIVACY: YouTubePrivacy[] = [
  'public',
  'unlisted',
  'private',
];

/**
 * Categories YouTube lets uploads use. The ids are fixed across regions
 * (videoCategories.list, assignable only), so they don't need fetching.
 */
export const YOUTUBE_CATEGORIES: Record<string, string> = {
  '1': 'Film & Animation',
  '2': 'Autos & Vehicles',
  '10': 'Music',
  '15': 'Pets & Animals',
  '17': 'Sports',
  '19': 'Travel & Events',
  '20': 'Gaming',
  '22': 'People & Blogs',
  '23': 'Comedy',
  '24': 'Entertainment',
  '25': 'News & Politics',
  '26': 'Howto & Style',
  '27': 'Education',
  '28': 'Science & Technology',
  '29': 'Nonprofits & Activism',
};
export const DEFAULT_CATEGORY = '22';

/** YouTube's limits: titles up to 100 characters, tags up to 500 in total, and no < or >. */
export const TITLE_MAX = 100;
export const TAGS_TOTAL_MAX = 500;
const NO_ANGLE_BRACKETS = /^[^<>]*$/;

/** How a video goes out on YouTube. The audience choice has no default: YouTube asks every creator to make it. */
export class YouTubeOptionsDto {
  @ApiPropertyOptional({
    description: 'Video title. Empty: the first line of the post text.',
    maxLength: TITLE_MAX,
  })
  @IsOptional()
  @IsString()
  @MaxLength(TITLE_MAX, {
    message: `YouTube titles can be up to ${TITLE_MAX} characters`,
  })
  @Matches(NO_ANGLE_BRACKETS, {
    message: 'YouTube titles can’t contain < or >',
  })
  title?: string;

  @ApiProperty({ enum: YOUTUBE_PRIVACY })
  @IsIn(YOUTUBE_PRIVACY, {
    message: 'Choose who can watch: public, unlisted or private',
  })
  privacy: YouTubePrivacy;

  @ApiProperty({
    description:
      'Whether the video is made for kids (YouTube and COPPA). Required.',
  })
  @IsBoolean({ message: 'Choose whether this video is made for kids' })
  madeForKids: boolean;

  @ApiPropertyOptional({ enum: Object.keys(YOUTUBE_CATEGORIES) })
  @IsOptional()
  @IsIn(Object.keys(YOUTUBE_CATEGORIES), { message: 'Choose a category' })
  categoryId?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50, { message: 'Use up to 50 tags' })
  @IsString({ each: true })
  @MaxLength(100, {
    each: true,
    message: 'Each tag can be up to 100 characters',
  })
  @Matches(NO_ANGLE_BRACKETS, {
    each: true,
    message: 'Tags can’t contain < or >',
  })
  tags?: string[];

  @ApiPropertyOptional({
    description: 'Tell subscribers about the video. Default true.',
  })
  @IsOptional()
  @IsBoolean()
  notifySubscribers?: boolean;

  @ApiPropertyOptional({
    description:
      'Realistic altered or synthetic content YouTube asks creators to disclose.',
  })
  @IsOptional()
  @IsBoolean()
  alteredContent?: boolean;

  @ApiPropertyOptional({
    description: 'Includes paid product placement, sponsorship or endorsement.',
  })
  @IsOptional()
  @IsBoolean()
  paidPromotion?: boolean;
}

/** Tags as YouTube counts them: a tag with a space counts its surrounding quotes. */
export function tagsLength(tags: string[]): number {
  return (
    tags.reduce(
      (sum, tag) => sum + tag.length + (tag.includes(' ') ? 2 : 0),
      0,
    ) + Math.max(0, tags.length - 1)
  );
}
