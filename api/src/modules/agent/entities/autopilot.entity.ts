import { Column, Entity, JoinColumn, OneToOne, type Relation } from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity.js';
import { Workspace } from '../../workspaces/entities/workspace.entity.js';

/**
 * A workspace's autopilot: keeps its calendar planned some weeks ahead with
 * AI drafts. Like every agent output, nothing goes out until a person
 * approves it.
 */
@Entity('autopilots')
export class Autopilot extends BaseEntity {
  /** One per workspace: the one-to-one relation makes it unique. */
  @Column('uuid')
  workspaceId: string;

  @OneToOne(() => Workspace, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workspaceId' })
  workspace: Relation<Workspace>;

  @Column({ type: 'boolean', default: false })
  enabled: boolean;

  /** What to post about: goals, products, themes, audience. */
  @Column({ type: 'text' })
  brief: string;

  /** Accounts to plan for. Removed accounts are skipped. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  accountIds: string[];

  @Column({ type: 'int', default: 4 })
  postsPerWeekPerAccount: number;

  /** How far ahead the calendar is kept planned. */
  @Column({ type: 'int', default: 5 })
  weeksAhead: number;

  @Column({ type: 'boolean', default: true })
  useTrends: boolean;

  /** Set when a run starts, cleared when it ends. */
  @Column({ type: 'timestamptz', nullable: true })
  runningSince: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastRunAt: Date | null;

  /** Drafts the last run created. */
  @Column({ type: 'int', nullable: true })
  lastRunPosts: number | null;

  /** Why the last run stopped early, for people. */
  @Column({ type: 'text', nullable: true })
  lastError: string | null;
}
