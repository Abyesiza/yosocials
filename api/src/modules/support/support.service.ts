import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { SupportMessage } from './entities/support-message.entity.js';
import {
  SupportTicket,
  type TicketCategory,
  type TicketStatus,
} from './entities/support-ticket.entity.js';

export interface TicketSummary {
  id: string;
  subject: string;
  category: TicketCategory;
  status: TicketStatus;
  createdAt: string;
  lastMessageAt: string;
  messages: number;
  /** Admin views only. */
  user?: { id: string; email: string; name: string };
}

export interface TicketDetail extends TicketSummary {
  thread: {
    id: string;
    body: string;
    fromStaff: boolean;
    author: string | null;
    createdAt: string;
  }[];
}

/** Support tickets: people open them and reply; admins answer and change their status. */
@Injectable()
export class SupportService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectRepository(SupportTicket)
    private readonly tickets: Repository<SupportTicket>,
    @InjectRepository(SupportMessage)
    private readonly messages: Repository<SupportMessage>,
  ) {}

  async open(
    userId: string,
    input: { subject: string; category: TicketCategory; body: string },
  ): Promise<TicketDetail> {
    const ticket = await this.db.transaction(async (m) => {
      const t = await m.save(
        m.create(SupportTicket, {
          userId,
          subject: input.subject.trim(),
          category: input.category,
          status: 'open',
          lastMessageAt: new Date(),
        }),
      );
      await m.save(
        m.create(SupportMessage, {
          ticketId: t.id,
          authorId: userId,
          fromStaff: false,
          body: input.body.trim(),
        }),
      );
      return t;
    });
    return this.detail(ticket.id, { userId });
  }

  /** A person's own tickets, or every ticket for admins (`userId` undefined). */
  async list(filter: {
    userId?: string;
    status?: TicketStatus;
    limit?: number;
    offset?: number;
  }): Promise<{ total: number; items: TicketSummary[] }> {
    const qb = this.tickets
      .createQueryBuilder('t')
      .innerJoin('t.user', 'u')
      .select([
        't.id AS id',
        't.subject AS subject',
        't.category AS category',
        't.status AS status',
        't.createdAt AS "createdAt"',
        't.lastMessageAt AS "lastMessageAt"',
        'u.id AS "userId"',
        'u.email AS email',
        'u.name AS name',
      ])
      .addSelect(
        '(SELECT COUNT(*)::int FROM support_messages m WHERE m."ticketId" = t.id)',
        'messages',
      );
    if (filter.userId)
      qb.andWhere('t.userId = :userId', { userId: filter.userId });
    if (filter.status)
      qb.andWhere('t.status = :status', { status: filter.status });
    const total = await qb.getCount();
    const rows = await qb
      .orderBy('t.lastMessageAt', 'DESC')
      .limit(filter.limit ?? 50)
      .offset(filter.offset ?? 0)
      .getRawMany<Record<string, string | number>>();
    return {
      total,
      items: rows.map((r) => this.summary(r, !filter.userId)),
    };
  }

  /** One ticket with its thread. Scoped to `userId` unless an admin asks. */
  async detail(id: string, scope: { userId?: string }): Promise<TicketDetail> {
    const ticket = await this.tickets.findOne({
      where: { id, ...(scope.userId && { userId: scope.userId }) },
      relations: { user: true },
    });
    if (!ticket) throw new NotFoundException('We couldn’t find that ticket.');
    const thread = await this.messages.find({
      where: { ticketId: id },
      relations: { author: true },
      order: { createdAt: 'ASC' },
    });
    return {
      id: ticket.id,
      subject: ticket.subject,
      category: ticket.category,
      status: ticket.status,
      createdAt: ticket.createdAt.toISOString(),
      lastMessageAt: ticket.lastMessageAt.toISOString(),
      messages: thread.length,
      ...(!scope.userId && {
        user: {
          id: ticket.user.id,
          email: ticket.user.email,
          name: ticket.user.name,
        },
      }),
      thread: thread.map((m) => ({
        id: m.id,
        body: m.body,
        fromStaff: m.fromStaff,
        // People see "Aby Socials support", not which admin replied.
        author:
          m.fromStaff && scope.userId
            ? 'Aby Socials support'
            : (m.author?.name ?? null),
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }

  /** Adds a message. A person's reply reopens the ticket; a staff reply waits on them. */
  async reply(
    id: string,
    authorId: string,
    body: string,
    asStaff: boolean,
  ): Promise<TicketDetail> {
    const ticket = await this.tickets.findOneBy({
      id,
      ...(!asStaff && { userId: authorId }),
    });
    if (!ticket) throw new NotFoundException('We couldn’t find that ticket.');
    await this.messages.save(
      this.messages.create({
        ticketId: id,
        authorId,
        fromStaff: asStaff,
        body: body.trim(),
      }),
    );
    await this.tickets.update(id, {
      lastMessageAt: new Date(),
      status: asStaff ? 'pending' : 'open',
    });
    return this.detail(id, asStaff ? {} : { userId: authorId });
  }

  async setStatus(
    id: string,
    status: TicketStatus,
    scope: { userId?: string },
  ): Promise<TicketDetail> {
    const result = await this.tickets.update(
      { id, ...(scope.userId && { userId: scope.userId }) },
      { status },
    );
    if (!result.affected)
      throw new NotFoundException('We couldn’t find that ticket.');
    return this.detail(id, scope);
  }

  private summary(
    r: Record<string, string | number>,
    withUser: boolean,
  ): TicketSummary {
    return {
      id: String(r.id),
      subject: String(r.subject),
      category: r.category as TicketCategory,
      status: r.status as TicketStatus,
      createdAt: new Date(r.createdAt).toISOString(),
      lastMessageAt: new Date(r.lastMessageAt).toISOString(),
      messages: Number(r.messages),
      ...(withUser && {
        user: {
          id: String(r.userId),
          email: String(r.email),
          name: String(r.name),
        },
      }),
    };
  }
}
