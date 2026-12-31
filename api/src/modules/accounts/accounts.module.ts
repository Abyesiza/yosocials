import { Module } from '@nestjs/common';
import { WorkspacesModule } from '../workspaces/workspaces.module.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IntegrationsModule } from '../integrations/integrations.module.js';
import { AccountsController } from './accounts.controller.js';
import { AccountsService } from './accounts.service.js';
import { OAuthStateService } from './oauth-state.service.js';
import { SocialAccount } from './entities/social-account.entity.js';
import { TikTokController } from './tiktok/tiktok.controller.js';
import { TikTokService } from './tiktok/tiktok.service.js';

@Module({
  imports: [
    WorkspacesModule,
    TypeOrmModule.forFeature([SocialAccount]),
    IntegrationsModule,
  ],
  controllers: [AccountsController, TikTokController],
  providers: [AccountsService, OAuthStateService, TikTokService],
  exports: [AccountsService],
})
export class AccountsModule {}
