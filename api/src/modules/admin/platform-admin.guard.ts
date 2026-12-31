import {
  applyDecorators,
  type CanActivate,
  type ExecutionContext,
  Injectable,
  NotFoundException,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { User } from '../users/entities/user.entity.js';
import {
  isPlatformAdmin,
  PlatformRole,
} from '../users/enums/platform-role.enum.js';
import { UsersService } from '../users/users.service.js';

const SUPER_ONLY = 'platform:super-only';

/**
 * Admin routes. Runs after the global sign-in guard. Everyone else gets 404,
 * so the admin area can't be discovered by probing.
 */
@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly users: UsersService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const { user } = context
      .switchToHttp()
      .getRequest<{ user?: User | null }>();
    if (!user) throw new UnauthorizedException('Log in to continue.');
    const role = this.users.roleOf(user);
    const superOnly = this.reflector.getAllAndOverride<boolean | undefined>(
      SUPER_ONLY,
      [context.getHandler(), context.getClass()],
    );
    const allowed = superOnly
      ? role === PlatformRole.SuperAdmin
      : isPlatformAdmin(role);
    if (!allowed) throw new NotFoundException('We couldn’t find that page.');
    return true;
  }
}

/** Every route of the controller needs an admin (or the super admin). */
export const PlatformAdminOnly = () =>
  applyDecorators(UseGuards(PlatformAdminGuard), ApiBearerAuth());

/** This route needs the super admin. */
export const SuperAdminOnly = () => SetMetadata(SUPER_ONLY, true);
