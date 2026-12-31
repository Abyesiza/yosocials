import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  type Relation,
} from 'typeorm';
import { BaseEntity } from '../../../common/entities/base.entity.js';
import { User } from '../../users/entities/user.entity.js';
import { SupportMessage } from './support-message.entity.js';

export const TICKET_CATEGORIES = [
  'account',
  'publishing',
  'billing',
  'bug',
  'feature',
  'other',
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

/** open: waiting on support. pending: waiting on the person. */
export const TICKET_STATUSES = [
  'open',
  'pending',
  'resolved',
  'closed',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

@Entity('support_tickets')
@Index(['status', 'lastMessageAt'])
export class SupportTicket extends BaseEntity {
  @Column('uuid')
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: Relation<User>;

  @Column({ type: 'varchar', length: 200 })
  subject: string;

  @Column({ type: 'varchar', length: 32, default: 'other' })
  category: TicketCategory;

  @Column({ type: 'varchar', length: 16, default: 'open' })
  status: TicketStatus;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  lastMessageAt: Date;

  @OneToMany(() => SupportMessage, (m) => m.ticket)
  messages: Relation<SupportMessage[]>;
}
