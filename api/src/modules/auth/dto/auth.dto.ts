import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { UserResponseDto } from '../../users/dto/user-response.dto.js';
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
} from '../../users/dto/password.constants.js';
import { WorkspaceResponseDto } from '../../workspaces/dto/workspace.dto.js';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class SignUpDto {
  @ApiProperty({ example: 'you@example.com' })
  @Transform(trim)
  @IsEmail({}, { message: 'Enter an email address, like name@example.com' })
  @MaxLength(320, { message: 'Enter an email address, like name@example.com' })
  email: string;

  @ApiProperty({ minLength: PASSWORD_MIN, maxLength: PASSWORD_MAX })
  @IsString({
    message: `Use at least ${PASSWORD_MIN} characters for your password`,
  })
  @MinLength(PASSWORD_MIN, {
    message: `Use at least ${PASSWORD_MIN} characters for your password`,
  })
  @MaxLength(PASSWORD_MAX, {
    message: `Use ${PASSWORD_MAX} characters or fewer for your password`,
  })
  password: string;

  @ApiProperty({ example: 'Joel', maxLength: 120 })
  @Transform(trim)
  @IsString({ message: 'Enter your name' })
  @MinLength(1, { message: 'Enter your name' })
  @MaxLength(120, { message: 'Use 120 characters or fewer for your name' })
  name: string;

  @ApiPropertyOptional({
    example: 'Acme Marketing',
    description:
      'Name of the first workspace. Defaults to "<name>\'s workspace".',
  })
  @IsOptional()
  @Transform(trim)
  @IsString({ message: 'Enter a workspace name' })
  @MinLength(1, { message: 'Enter a workspace name' })
  @MaxLength(120, {
    message: 'Use 120 characters or fewer for the workspace name',
  })
  workspaceName?: string;
}

export class SignInDto {
  @ApiProperty()
  @Transform(trim)
  @IsEmail({}, { message: 'Enter an email address, like name@example.com' })
  @MaxLength(320, { message: 'Enter an email address, like name@example.com' })
  email: string;

  @ApiProperty()
  @IsString({ message: 'Enter your password' })
  @MaxLength(PASSWORD_MAX, {
    message: `Use ${PASSWORD_MAX} characters or fewer for your password`,
  })
  password: string;
}

export class RefreshTokenDto {
  @ApiProperty()
  @IsString()
  @MinLength(20)
  @MaxLength(512)
  refreshToken: string;
}

export class AuthTokensDto {
  @ApiProperty({ description: 'Send as `Authorization: Bearer <token>`' })
  accessToken: string;

  @ApiProperty({ description: 'Single use. Exchange at /auth/refresh.' })
  refreshToken: string;

  @ApiProperty({ description: 'Seconds until the access token expires' })
  expiresIn: number;

  @ApiProperty({ example: 'Bearer' })
  tokenType: 'Bearer';
}

export class AuthResponseDto {
  @ApiProperty({ type: UserResponseDto }) user: UserResponseDto;
  @ApiProperty({ type: AuthTokensDto }) tokens: AuthTokensDto;
}

export class SignUpResponseDto extends AuthResponseDto {
  @ApiProperty({ type: WorkspaceResponseDto }) workspace: WorkspaceResponseDto;
}

export class SignInMethodsDto {
  @ApiProperty() password: boolean;
  @ApiProperty() google: boolean;
}

export class GoogleStartResponseDto {
  @ApiProperty({ description: 'Send the browser here' }) url: string;
  @ApiProperty() state: string;
  @ApiProperty({
    description:
      'Opaque. Keep it (an httpOnly cookie) and send it back with the code.',
  })
  transaction: string;
}

export class GoogleCallbackDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(2048)
  code: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(256)
  state: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(4096)
  transaction: string;

  @ApiPropertyOptional({ description: 'The `iss` Google sent back (RFC 9207)' })
  @IsOptional()
  @IsString()
  @MaxLength(256)
  iss?: string;
}

export class GoogleSignInResponseDto extends AuthResponseDto {
  @ApiPropertyOptional({
    type: WorkspaceResponseDto,
    nullable: true,
    description: 'Set when this sign-in created the account',
  })
  workspace: WorkspaceResponseDto | null;
}

/** Sent with a 409 from the Google callback when a password account already uses the email. */
export class GoogleConfirmPasswordDto {
  @ApiProperty({ example: 'GOOGLE_CONFIRM_PASSWORD' }) code: string;
  @ApiProperty() message: string;
  @ApiProperty() email: string;
  @ApiProperty({
    description: 'Opaque, 10 minutes. Send it back with the password.',
  })
  ticket: string;
}

export class GoogleConfirmDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(4096)
  ticket: string;

  @ApiProperty()
  @IsString({ message: 'Enter your password' })
  @MinLength(1, { message: 'Enter your password' })
  @MaxLength(PASSWORD_MAX, {
    message: `Use ${PASSWORD_MAX} characters or fewer for your password`,
  })
  password: string;
}

export class AuthOptionsDto {
  @ApiProperty({ description: 'Whether Continue with Google is set up' })
  google: boolean;
}

export class MeResponseDto {
  @ApiProperty({ type: UserResponseDto }) user: UserResponseDto;
  @ApiProperty({ type: SignInMethodsDto }) signInMethods: SignInMethodsDto;
  @ApiProperty({ type: [WorkspaceResponseDto] })
  workspaces: WorkspaceResponseDto[];
}

export class DeleteAccountDto {
  @ApiPropertyOptional({ description: 'Current password, to confirm' })
  @IsOptional()
  @IsString({ message: 'Enter your password' })
  @MinLength(1, { message: 'Enter your password' })
  @MaxLength(PASSWORD_MAX, {
    message: `Use ${PASSWORD_MAX} characters or fewer for your password`,
  })
  password?: string;

  @ApiPropertyOptional({
    description: 'For accounts without a password: their email, to confirm',
  })
  @IsOptional()
  @IsString({ message: 'Type your email address' })
  @MaxLength(320, { message: 'Type your email address' })
  email?: string;
}
