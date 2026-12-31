import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  type ValueTransformer,
} from 'typeorm';
import { SocialAccount } from '../../accounts/entities/social-account.entity.js';

// Postgres returns bigint as a string; these counts stay well inside a JS number.
const count: ValueTransformer = {
  to: (v: number | null | undefined) => v ?? null,
  from: (v: string | null) => (v === null ? null : Number(v)),
};

/**
 * An account's audience at one point in time (followers, following, posts),
 * so growth can be shown. Collected by Inngest a few times a day.
 */
@Entity('account_stat_snapshots')
@Index(['accountId', 'capturedAt'])
export class AccountStatSnapshot {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  accountId: string;

  @ManyToOne(() => SocialAccount, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'accountId' })
  account: Relation<SocialAccount>;

  @CreateDateColumn({ type: 'timestamptz' })
  capturedAt: Date;

  // bigint: TikTok like totals can pass 2^31.
  @Column({ type: 'bigint', nullable: true, transformer: count })
  followers: number | null;

  @Column({ type: 'bigint', nullable: true, transformer: count })
  following: number | null;

  @Column({ type: 'bigint', nullable: true, transformer: count })
  posts: number | null;

  @Column({ type: 'bigint', nullable: true, transformer: count })
  likes: number | null;

  @Column({ type: 'jsonb', default: {} })
  raw: Record<string, unknown>;
}
