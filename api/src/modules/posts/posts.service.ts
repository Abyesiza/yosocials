import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, Not, Repository } from 'typeorm';
import { errorMessage } from '../../common/http/error-message.js';
import type { Paginated } from '../../common/dto/pagination-query.dto.js';
import { MediaStorageService } from '../../common/storage/media-storage.service.js';
import { MEDIA_TYPES } from '../../common/storage/media-types.js';
import { AccountsService } from '../accounts/accounts.service.js';
import type { SocialAccount } from '../accounts/entities/social-account.entity.js';
import type { PublishInput } from '../integrations/interfaces/platform-provider.interface.js';
import { IntegrationsRegistry } from '../integrations/integrations.registry.js';
import { JobQueue } from '../jobs/job-queue.service.js';
import { SchedulingService } from '../scheduling/scheduling.service.js';
import { textLength } from '../../common/text/text-length.js';
import type { CreatePostDto } from './dto/create-post.dto.js';
import type { ListPostsQueryDto } from './dto/list-posts-query.dto.js';
import type { MediaItemDto } from './dto/media-item.dto.js';
import { PostResponseDto } from './dto/post-response.dto.js';
import type { SchedulePostDto } from './dto/schedule-post.dto.js';
import type {
  UpdatePostDto,
  UpdatePostTargetDto,
} from './dto/update-post.dto.js';
import { PostTarget } from './entities/post-target.entity.js';
import {
  mediaFor,
  mediaPaths,
  Post,
  type MediaVariant,
  type PostMedia,
} from './entities/post.entity.js';
import { mediaIssues } from '../integrations/media-spec.js';
import { PostSource, TargetStatus } from './enums/post-status.enum.js';

/** Targets in these states can still be edited, scheduled or published. */
export const EDITABLE_STATUSES: readonly TargetStatus[] = [
  TargetStatus.Draft,
  TargetStatus.Scheduled,
  TargetStatus.Failed,
];

export interface CreatePostOptions {
  source?: PostSource;
  /** Keep every target as a draft even when it has a time (agent output). */
  asDraft?: boolean;
  /** The user creating it, recorded as the post's author. */
  createdById?: string | null;
  /** Why the engine chose each account's time (agent plans), by account id. */
  scheduleReasons?: Map<string, string>;
}

/** Every method is scoped to one workspace; posts of others are "not found". */
@Injectable()
export class PostsService {
  constructor(
    @InjectRepository(Post) private readonly posts: Repository<Post>,
    @InjectRepository(PostTarget)
    private readonly targets: Repository<PostTarget>,
    private readonly accounts: AccountsService,
    private readonly registry: IntegrationsRegistry,
    private readonly storage: MediaStorageService,
    private readonly scheduling: SchedulingService,
    private readonly jobs: JobQueue,
  ) {}

  async create(
    workspaceId: string,
    dto: CreatePostDto,
    options: CreatePostOptions = {},
  ): Promise<Post> {
    const accountIds = dto.targets.map((t) => t.accountId);
    if (new Set(accountIds).size !== accountIds.length) {
      throw new BadRequestException(
        'Each account can appear only once in a post. Remove the extra one.',
      );
    }
    // Also proves every account belongs to this workspace.
    const accounts = new Map(
      (await this.accounts.findMany(workspaceId, accountIds)).map((a) => [
        a.id,
        a,
      ]),
    );

    const targets: PostTarget[] = [];
    for (const t of dto.targets) {
      const account = accounts.get(t.accountId)!;
      const scheduledAt = t.scheduledAt ?? dto.scheduledAt ?? null;
      targets.push(
        this.targets.create({
          accountId: t.accountId,
          account,
          text: t.text ?? null,
          options: await this.parseOptions(account, t.options),
          scheduledAt,
          scheduleReason: options.scheduleReasons?.get(t.accountId) ?? null,
          status:
            scheduledAt && !options.asDraft
              ? TargetStatus.Scheduled
              : TargetStatus.Draft,
        }),
      );
    }
    const post = this.posts.create({
      workspaceId,
      createdById: options.createdById ?? null,
      title: dto.title ?? null,
      body: dto.body,
      media: this.toMedia(workspaceId, dto.media ?? []),
      source: options.source ?? PostSource.Manual,
      targets,
    });

    this.assertTextFits(post, post.targets);
    const scheduled = post.targets.filter(
      (t) => t.status === TargetStatus.Scheduled,
    );
    this.assertReady(post, scheduled);
    await this.assertSpacing(workspaceId, scheduled);
    const saved = await this.posts.save(post);
    await this.jobs.targetsScheduled(scheduled);
    return this.findOne(workspaceId, saved.id);
  }

  /**
   * Every account's posts in the workspace due or published in [from, to],
   * failed ones aside: what's already on the calendar, for the planner.
   */
  onCalendar(workspaceId: string, from: Date, to: Date): Promise<PostTarget[]> {
    return this.targets.find({
      where: [
        {
          post: { workspaceId },
          status: Not(TargetStatus.Failed),
          scheduledAt: Between(from, to),
        },
        {
          post: { workspaceId },
          status: Not(TargetStatus.Failed),
          publishedAt: Between(from, to),
        },
      ],
      relations: { post: true, account: true },
      order: { scheduledAt: 'ASC' },
      take: 300,
    });
  }

  async findAll(
    workspaceId: string,
    query: ListPostsQueryDto,
  ): Promise<Paginated<Post>> {
    const qb = this.posts
      .createQueryBuilder('post')
      .select('post.id')
      .where('post.workspaceId = :workspaceId', { workspaceId });
    if (query.source) {
      qb.andWhere('post.source = :source', { source: query.source });
    }
    if (query.status) {
      qb.andWhere(
        'EXISTS (SELECT 1 FROM post_targets t WHERE t."postId" = post.id AND t.status = :status)',
        { status: query.status },
      );
    }
    const [page, total] = await qb
      .orderBy('post.createdAt', 'DESC')
      .skip(query.offset)
      .take(query.limit)
      .getManyAndCount();

    const items = page.length
      ? await this.posts.find({
          where: { id: In(page.map((p) => p.id)) },
          relations: { targets: { account: true } },
          order: { createdAt: 'DESC' },
        })
      : [];
    return { items, total, limit: query.limit, offset: query.offset };
  }

  async findOne(workspaceId: string, id: string): Promise<Post> {
    const post = await this.posts.findOne({
      where: { id, workspaceId },
      relations: { targets: { account: true } },
    });
    if (!post)
      throw new NotFoundException(
        'We couldn’t find that post in this workspace.',
      );
    return post;
  }

  async update(
    workspaceId: string,
    id: string,
    dto: UpdatePostDto,
  ): Promise<Post> {
    const post = await this.findOne(workspaceId, id);
    if (dto.title !== undefined) post.title = dto.title;
    if (dto.body !== undefined) {
      this.assertNotPublishing(post);
      post.body = dto.body;
    }
    const dropped: string[] = [];
    if (dto.media !== undefined) {
      this.assertNotPublishing(post);
      const media = this.toMedia(workspaceId, dto.media);
      const kept = new Set(mediaPaths(media));
      dropped.push(...mediaPaths(post.media).filter((p) => !kept.has(p)));
      post.media = media;
    }
    this.assertTextFits(post, this.editable(post));
    this.assertReady(
      post,
      post.targets.filter((t) => t.status === TargetStatus.Scheduled),
    );
    await this.posts.save(post);
    // Only after the save, so a rejected edit never loses files.
    await this.storage.remove(dropped);
    return this.findOne(workspaceId, id);
  }

  async updateTarget(
    workspaceId: string,
    postId: string,
    targetId: string,
    dto: UpdatePostTargetDto,
  ): Promise<Post> {
    const post = await this.findOne(workspaceId, postId);
    const target = this.getTarget(post, targetId);
    if (!EDITABLE_STATUSES.includes(target.status)) {
      throw new ConflictException(
        `The ${this.registry.get(target.account.platform).displayName} version is ${target.status === TargetStatus.Published ? 'already published' : 'being published'} and can’t be edited.`,
      );
    }
    if (dto.text !== undefined) target.text = dto.text;
    // A draft's note (e.g. why it couldn't publish) is stale once it's edited.
    if (target.status === TargetStatus.Draft) target.lastError = null;
    if (dto.options !== undefined) {
      target.options = await this.parseOptions(
        target.account,
        dto.options ?? undefined,
      );
    }
    const moved =
      dto.scheduledAt !== undefined &&
      dto.scheduledAt?.getTime() !== target.scheduledAt?.getTime();
    if (moved) {
      target.scheduledAt = dto.scheduledAt ?? null;
      // A person chose this time, so the engine's reason no longer applies.
      target.scheduleReason = null;
      if (
        dto.scheduledAt === null &&
        target.status === TargetStatus.Scheduled
      ) {
        target.status = TargetStatus.Draft;
      }
      // A new future time for a failed or missed post schedules it again.
      if (
        target.status === TargetStatus.Failed &&
        dto.scheduledAt &&
        dto.scheduledAt.getTime() > Date.now()
      ) {
        target.status = TargetStatus.Scheduled;
        target.attempts = 0;
        target.lastError = null;
      }
    }
    this.assertTextFits(post, [target]);
    if (target.status === TargetStatus.Scheduled) {
      this.assertReady(post, [target]);
      if (moved) await this.assertSpacing(workspaceId, [target]);
    }
    await this.targets.save(target);
    if (moved && target.status === TargetStatus.Scheduled) {
      await this.jobs.targetsScheduled([target]);
    }
    return this.findOne(workspaceId, postId);
  }

  /**
   * Deletes one account's version of a post. Deleting the last one deletes
   * the post. Returns the post that's left, or null.
   */
  async removeTarget(
    workspaceId: string,
    postId: string,
    targetId: string,
  ): Promise<Post | null> {
    const post = await this.findOne(workspaceId, postId);
    const target = this.getTarget(post, targetId);
    if (!EDITABLE_STATUSES.includes(target.status)) {
      throw new ConflictException(
        `The ${this.registry.get(target.account.platform).displayName} version is ${target.status === TargetStatus.Published ? 'already published' : 'being published'}, so it can’t be deleted here. Delete it on ${this.registry.get(target.account.platform).displayName} instead.`,
      );
    }
    if (post.targets.length === 1) {
      await this.remove(workspaceId, postId);
      return null;
    }
    await this.targets.delete({ id: target.id, postId: post.id });
    return this.findOne(workspaceId, postId);
  }

  /**
   * Approves draft (or failed) targets for publishing at their scheduledAt.
   * Each account is checked on its own: the ones that pass are scheduled,
   * and the others stay as they were with the reason in `lastError`. Fails
   * only when none can be scheduled.
   */
  async schedule(
    workspaceId: string,
    postId: string,
    dto: SchedulePostDto,
  ): Promise<Post> {
    const post = await this.findOne(workspaceId, postId);
    const chosen = dto.targetIds
      ? dto.targetIds.map((id) => this.getTarget(post, id))
      : post.targets.filter((t) => t.status === TargetStatus.Draft);

    if (chosen.length === 0) {
      throw new BadRequestException(
        'There are no drafts in this post to schedule.',
      );
    }
    const approved: PostTarget[] = [];
    const rejected: { target: PostTarget; problem: string }[] = [];
    for (const target of chosen) {
      try {
        await this.checkSchedulable(workspaceId, post, target);
        approved.push(target);
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        rejected.push({ target, problem: errorMessage(error) });
      }
    }
    if (approved.length === 0) {
      const conflict = rejected.every(
        ({ target }) => !EDITABLE_STATUSES.includes(target.status),
      );
      const problems = rejected.map((r) => r.problem);
      throw conflict
        ? new ConflictException(problems.join(' '))
        : new BadRequestException(problems);
    }

    for (const target of approved) {
      target.status = TargetStatus.Scheduled;
      target.attempts = 0;
      target.lastError = null;
    }
    for (const { target, problem } of rejected) {
      if (EDITABLE_STATUSES.includes(target.status)) target.lastError = problem;
    }
    await this.targets.save([
      ...approved,
      ...rejected
        .map((r) => r.target)
        .filter((t) => EDITABLE_STATUSES.includes(t.status)),
    ]);
    await this.jobs.targetsScheduled(approved);
    return this.findOne(workspaceId, postId);
  }

  private async checkSchedulable(
    workspaceId: string,
    post: Post,
    target: PostTarget,
  ): Promise<void> {
    const where = `${target.account.handle} on ${this.registry.get(target.account.platform).displayName}`;
    if (
      target.status !== TargetStatus.Draft &&
      target.status !== TargetStatus.Failed
    ) {
      throw new ConflictException(
        `${where} is already ${target.status}. Only drafts and failed posts can be scheduled.`,
      );
    }
    if (!target.scheduledAt) {
      throw new BadRequestException(
        `Choose a time for ${where} before you schedule it.`,
      );
    }
    if (target.scheduledAt.getTime() <= Date.now()) {
      throw new BadRequestException(
        `The time for ${where} has passed. Choose a new time, or publish it now.`,
      );
    }
    this.assertReady(post, [target]);
    await this.assertSpacing(workspaceId, [target]);
  }

  /** Moves scheduled targets back to draft. */
  async unschedule(workspaceId: string, postId: string): Promise<Post> {
    const post = await this.findOne(workspaceId, postId);
    await this.targets.update(
      { postId: post.id, status: TargetStatus.Scheduled },
      { status: TargetStatus.Draft },
    );
    return this.findOne(workspaceId, post.id);
  }

  /** Removes the post from Aby Socials. Already-published posts stay live. */
  async remove(workspaceId: string, id: string): Promise<void> {
    const post = await this.findOne(workspaceId, id);
    this.assertNotPublishing(post);
    const paths = mediaPaths(post.media);
    await this.posts.remove(post);
    await this.storage.remove(paths);
  }

  respond(post: Post): PostResponseDto {
    return PostResponseDto.from(post, (path) => this.storage.publicUrl(path));
  }

  /** What the platform receives for this target. */
  publishInput(post: Post, target: PostTarget): PublishInput {
    return {
      text: target.effectiveText(post),
      idempotencyKey: target.id,
      options: target.options,
      // Each platform gets the copy prepared for it, or the original.
      media: post.media.map((m) => {
        const file = mediaFor(m, target.account.platform);
        return {
          kind: m.kind,
          url: this.storage.publicUrl(file.path),
          contentType: file.contentType,
          size: file.size,
          durationSec: m.durationSec ?? null,
          width: file.width ?? null,
          height: file.height ?? null,
        };
      }),
    };
  }

  /**
   * Rejects targets their platform can't take as they are: too long, or
   * missing what it requires (TikTok: media and posting settings).
   */
  assertReady(post: Post, targets: PostTarget[]): void {
    this.assertTextFits(post, targets);
    const problems = targets.flatMap((target) => {
      const provider = this.registry.get(target.account.platform);
      const input = this.publishInput(post, target);
      return [
        ...mediaIssues(input.media, provider.capabilities.media),
        ...(provider.readinessIssues?.(input) ?? []),
      ].map(
        (issue) =>
          `To post to ${target.account.handle} on ${provider.displayName}, ${issue}`,
      );
    });
    if (problems.length > 0) throw new BadRequestException(problems);
  }

  /** Keeps each account within its platform's daily cap and spacing. */
  private assertSpacing(
    workspaceId: string,
    targets: PostTarget[],
  ): Promise<void> {
    return this.scheduling.assertCanSchedule(
      workspaceId,
      targets.map((t) => ({
        id: t.id,
        account: t.account,
        scheduledAt: t.scheduledAt!,
      })),
    );
  }

  /** Rejects text that's longer than a platform allows. */
  assertTextFits(post: Post, targets: PostTarget[]): void {
    const problems = targets.flatMap((target) => {
      const issue = this.textLengthIssue(
        target.effectiveText(post),
        target.account,
      );
      return issue ? [issue] : [];
    });
    if (problems.length > 0) throw new BadRequestException(problems);
  }

  textLengthIssue(text: string, account: SocialAccount): string | null {
    const { capabilities, displayName } = this.registry.get(account.platform);
    const length = textLength(text, capabilities.lengthUnit);
    return length > capabilities.maxTextLength
      ? `${displayName} allows ${capabilities.maxTextLength} characters; the text for ${account.handle} has ${length}. Shorten it or edit the ${displayName} version.`
      : null;
  }

  private async parseOptions(
    account: SocialAccount,
    raw: Record<string, unknown> | undefined,
  ): Promise<Record<string, unknown> | null> {
    if (raw === undefined) return null;
    const provider = this.registry.get(account.platform);
    if (!provider.parseTargetOptions) {
      throw new BadRequestException(
        `${provider.displayName} posts don’t have extra settings.`,
      );
    }
    return provider.parseTargetOptions(raw);
  }

  /** Uploads must come from this workspace; one video, or images only. */
  private toMedia(workspaceId: string, items: MediaItemDto[]): PostMedia[] {
    const media = items.map((m): PostMedia => {
      if (!m.path.startsWith(`${workspaceId}_`)) {
        throw new BadRequestException(
          'That file belongs to another workspace. Upload it here, then attach it.',
        );
      }
      const kind = MEDIA_TYPES[m.contentType].kind;
      return {
        path: m.path,
        kind,
        contentType: m.contentType,
        size: m.size,
        width: m.width ?? null,
        height: m.height ?? null,
        durationSec: kind === 'video' ? (m.durationSec ?? null) : null,
        variants: (m.variants ?? []).map((v): MediaVariant => {
          if (!v.path.startsWith(`${workspaceId}_`)) {
            throw new BadRequestException(
              'That file belongs to another workspace. Upload it here, then attach it.',
            );
          }
          if (MEDIA_TYPES[v.contentType].kind !== kind) {
            throw new BadRequestException(
              'A prepared copy must be the same kind of media as the original.',
            );
          }
          return {
            platform: v.platform,
            path: v.path,
            contentType: v.contentType,
            size: v.size,
            width: v.width ?? null,
            height: v.height ?? null,
          };
        }),
      };
    });
    for (const m of media) {
      const platforms = m.variants!.map((v) => v.platform);
      if (new Set(platforms).size !== platforms.length) {
        throw new BadRequestException(
          'A file has two copies for the same platform. Remove the media and add it again.',
        );
      }
    }
    if (new Set(media.map((m) => m.path)).size !== media.length) {
      throw new BadRequestException(
        'The same file is attached twice. Remove one copy.',
      );
    }
    const videos = media.filter((m) => m.kind === 'video').length;
    if (videos > 0 && media.length > 1) {
      throw new BadRequestException(
        'Attach one video, or images only. Videos and images can’t be mixed.',
      );
    }
    return media;
  }

  private editable(post: Post): PostTarget[] {
    return post.targets.filter((t) => EDITABLE_STATUSES.includes(t.status));
  }

  private getTarget(post: Post, targetId: string): PostTarget {
    const target = post.targets.find((t) => t.id === targetId);
    if (!target) {
      throw new NotFoundException(
        'We couldn’t find that account’s version of this post. Refresh the page and try again.',
      );
    }
    return target;
  }

  private assertNotPublishing(post: Post): void {
    if (post.targets.some((t) => t.status === TargetStatus.Publishing)) {
      throw new ConflictException(
        'This post is being published right now. Wait until it finishes, then try again.',
      );
    }
  }
}
