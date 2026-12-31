import { createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import type { EnvironmentVariables } from '../../config/env.validation.js';
import { PageView } from './entities/page-view.entity.js';

const BOT =
  /bot|crawl|spider|slurp|preview|monitor|headless|lighthouse|curl|wget|python|axios|node-fetch/i;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const SKIP = /^\/(api|bff|_next|media|favicon|robots|sitemap)(\/|\.|$)/;
/** Views older than this are deleted (prune-page-views). */
export const KEEP_VISITS_DAYS = 400;

export interface VisitInput {
  path: string;
  referrer?: string;
  ip?: string;
  userAgent?: string;
  country?: string;
  signedIn?: boolean;
  /** Our own site's host, so internal navigation isn't counted as a referrer. */
  host?: string;
}

/** Records page views without cookies or personal data. */
@Injectable()
export class VisitsService {
  private readonly secret: string;

  constructor(
    @InjectRepository(PageView) private readonly views: Repository<PageView>,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.secret = config.get('JWT_SECRET', { infer: true });
  }

  /** False when the view was ignored (a bot, an API path, an invalid path). */
  async record(input: VisitInput, now = new Date()): Promise<boolean> {
    const path = normalizePath(input.path);
    const ua = input.userAgent ?? '';
    if (!path || !ua || BOT.test(ua)) return false;
    // The daily salt means a visitor can't be linked from one day to the next.
    const day = now.toISOString().slice(0, 10);
    const visitorHash = createHmac('sha256', `${this.secret}:${day}`)
      .update(`${input.ip ?? ''}|${ua}`)
      .digest('hex')
      .slice(0, 32);
    await this.views.insert({
      path,
      visitorHash,
      referrerHost: referrerHost(input.referrer, input.host),
      country: /^[A-Z]{2}$/.test(input.country ?? '') ? input.country! : null,
      device: deviceOf(ua),
      signedIn: Boolean(input.signedIn),
    });
    return true;
  }

  async prune(): Promise<number> {
    const result = await this.views.delete({
      createdAt: LessThan(new Date(Date.now() - KEEP_VISITS_DAYS * 86_400_000)),
    });
    return result.affected ?? 0;
  }
}

export function normalizePath(raw: string): string | null {
  if (typeof raw !== 'string' || !raw.startsWith('/')) return null;
  const path =
    raw.split(/[?#]/)[0].replace(UUID, ':id').replace(/\/+$/, '') || '/';
  if (SKIP.test(path) || path.length > 300) return null;
  return path;
}

function referrerHost(referrer?: string, ownHost?: string): string | null {
  if (!referrer) return null;
  try {
    const host = new URL(referrer).host.replace(/^www\./, '').slice(0, 200);
    return host && host !== ownHost?.replace(/^www\./, '') ? host : null;
  } catch {
    return null;
  }
}

function deviceOf(ua: string): PageView['device'] {
  if (/ipad|tablet/i.test(ua)) return 'tablet';
  if (/mobi|android|iphone/i.test(ua)) return 'mobile';
  return 'desktop';
}
