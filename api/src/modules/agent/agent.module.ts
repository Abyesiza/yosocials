import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WorkspacesModule } from '../workspaces/workspaces.module.js';
import { AccountsModule } from '../accounts/accounts.module.js';
import { IntegrationsModule } from '../integrations/integrations.module.js';
import { PostsModule } from '../posts/posts.module.js';
import { SchedulingModule } from '../scheduling/scheduling.module.js';
import { TrendsModule } from '../trends/trends.module.js';
import { AgentController } from './agent.controller.js';
import { AgentService } from './agent.service.js';
import { AutopilotController } from './autopilot.controller.js';
import { AutopilotService } from './autopilot.service.js';
import { Autopilot } from './entities/autopilot.entity.js';
import { GeminiLanguageModel } from './gemini/gemini-language-model.js';
import { LANGUAGE_MODEL } from './interfaces/language-model.interface.js';

@Module({
  imports: [
    WorkspacesModule,
    TypeOrmModule.forFeature([Autopilot]),
    AccountsModule,
    PostsModule,
    IntegrationsModule,
    SchedulingModule,
    TrendsModule,
  ],
  controllers: [AgentController, AutopilotController],
  providers: [
    AgentService,
    AutopilotService,
    { provide: LANGUAGE_MODEL, useClass: GeminiLanguageModel },
  ],
  exports: [AutopilotService],
})
export class AgentModule {}
