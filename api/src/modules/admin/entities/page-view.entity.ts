import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * One page view. No cookies and nothing personal: `visitorHash` is a hash
 * of IP + browser + a secret that rotates daily, so a person counts once a
 * day and can't be followed across days (the Plausible approach).
 */
@Entity('page_views')
@Index(['createdAt'])
@Index(['visitorHash', 'createdAt'])
export class PageView {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  /** Path only, ids replaced with :id, no query string. */
  @Column({ type: 'varchar', length: 300 })
  path: string;

  @Column({ type: 'char', length: 32 })
  visitorHash: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  referrerHost: string | null;

  @Column({ type: 'char', length: 2, nullable: true })
  country: string | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  device: 'mobile' | 'tablet' | 'desktop' | null;

  /** Set when a logged-in person viewed it, for "active users". */
  @Column({ type: 'boolean', default: false })
  signedIn: boolean;
}
