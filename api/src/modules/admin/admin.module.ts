import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SupportModule } from '../support/support.module.js';
import { User } from '../users/entities/user.entity.js';
import { UsersModule } from '../users/users.module.js';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { PageView } from './entities/page-view.entity.js';
import { PlatformAdminGuard } from './platform-admin.guard.js';
import { VisitsController } from './visits.controller.js';
import { VisitsService } from './visits.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([PageView, User]),
    UsersModule,
    SupportModule,
  ],
  controllers: [AdminController, VisitsController],
  providers: [AdminService, VisitsService, PlatformAdminGuard],
  exports: [VisitsService],
})
export class AdminModule {}
