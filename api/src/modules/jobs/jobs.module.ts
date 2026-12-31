import {
  type MiddlewareConsumer,
  Module,
  type NestModule,
  RequestMethod,
} from '@nestjs/common';
import { serve } from 'inngest/express';
import { AdminModule } from '../admin/admin.module.js';
import { AgentModule } from '../agent/agent.module.js';
import { AnalyticsModule } from '../analytics/analytics.module.js';
import { PublishingModule } from '../publishing/publishing.module.js';
import { JobFunctions } from './job-functions.js';
import { JobQueue } from './job-queue.service.js';

/**
 * Serves the Inngest functions at /api/inngest. Inngest signs every request
 * with the signing key, so the route skips the sign-in guard (middleware
 * answers before guards run). Not mounted when Inngest isn't set up.
 */
@Module({
  imports: [PublishingModule, AnalyticsModule, AgentModule, AdminModule],
  providers: [JobFunctions],
})
export class JobsModule implements NestModule {
  constructor(
    private readonly queue: JobQueue,
    private readonly functions: JobFunctions,
  ) {}

  configure(consumer: MiddlewareConsumer): void {
    if (!this.queue.client) return;
    consumer
      .apply(
        serve({ client: this.queue.client, functions: this.functions.all() }),
      )
      .forRoutes({ path: 'inngest', method: RequestMethod.ALL });
  }
}
