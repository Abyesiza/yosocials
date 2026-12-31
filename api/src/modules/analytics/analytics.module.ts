import { Module } from '@nestjs/common';
import { WorkspacesModule } from '../workspaces/workspaces.module.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountsModule } from '../accounts/accounts.module.js';
import { IntegrationsModule } from '../integrations/integrations.module.js';
import { PostsModule } from '../posts/posts.module.js';
import { AnalyticsController } from './analytics.controller.js';
import { AnalyticsService } from './analytics.service.js';
import { SocialAccount } from '../accounts/entities/social-account.entity.js';
import { AudienceService } from './audience.service.js';
import { AccountStatSnapshot } from './entities/account-stat-snapshot.entity.js';
import { PostMetricSnapshot } from './entities/post-metric-snapshot.entity.js';

@Module({
  imports: [
    WorkspacesModule,
    TypeOrmModule.forFeature([
      PostMetricSnapshot,
      AccountStatSnapshot,
      SocialAccount,
    ]),
    PostsModule,
    AccountsModule,
    IntegrationsModule,
  ],
  controllers: [AnalyticsController],
  providers: [AnalyticsService, AudienceService],
  exports: [AnalyticsService, AudienceService],
})
export class AnalyticsModule {}
