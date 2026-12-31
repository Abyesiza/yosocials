import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { User } from '../entities/user.entity.js';
import { PlatformRole } from '../enums/platform-role.enum.js';

export class UserResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() email: string;
  @ApiProperty() name: string;
  @ApiPropertyOptional({ nullable: true }) lastSignInAt: Date | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty({ enum: PlatformRole }) platformRole: PlatformRole;

  /** `role` comes from UsersService.roleOf, which knows the super admin. */
  static from(user: User, role: PlatformRole): UserResponseDto {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      lastSignInAt: user.lastSignInAt,
      createdAt: user.createdAt,
      platformRole: role,
    };
  }
}
