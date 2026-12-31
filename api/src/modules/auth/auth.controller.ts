import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ThrottleGuard } from '../../common/throttle/throttle.guard.js';
import {
  ChangePasswordDto,
  UpdateProfileDto,
} from '../users/dto/update-profile.dto.js';
import { UserResponseDto } from '../users/dto/user-response.dto.js';
import type { User } from '../users/entities/user.entity.js';
import { UsersService } from '../users/users.service.js';
import { WorkspaceResponseDto } from '../workspaces/dto/workspace.dto.js';
import { WorkspaceRole } from '../workspaces/enums/workspace-role.enum.js';
import { WorkspacesService } from '../workspaces/workspaces.service.js';
import { AccountDeletionService } from './account-deletion.service.js';
import { AuthService, type GoogleSession } from './auth.service.js';
import {
  AuthOptionsDto,
  AuthResponseDto,
  AuthTokensDto,
  DeleteAccountDto,
  GoogleCallbackDto,
  GoogleConfirmDto,
  GoogleConfirmPasswordDto,
  GoogleSignInResponseDto,
  GoogleStartResponseDto,
  MeResponseDto,
  SignInMethodsDto,
  RefreshTokenDto,
  SignInDto,
  SignUpDto,
  SignUpResponseDto,
} from './dto/auth.dto.js';
import { GoogleSignInService } from './google/google-sign-in.service.js';

/** Sign-up, sign-in and token rotation. Rate limited per IP. */
@ApiTags('auth')
@Public()
@UseGuards(ThrottleGuard)
@ApiTooManyRequestsResponse({ description: 'Too many attempts; wait a minute' })
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    private readonly google: GoogleSignInService,
  ) {}

  /** Which ways to log in the web app should offer. */
  @Get('options')
  @ApiOkResponse({ type: AuthOptionsDto })
  options(): AuthOptionsDto {
    return { google: this.google.isConfigured() };
  }

  @Post('google/start')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: GoogleStartResponseDto })
  googleStart(): GoogleStartResponseDto {
    return this.google.start();
  }

  /** Logs in with Google, creating the account and its first workspace on first use. */
  @Post('google/callback')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: GoogleSignInResponseDto })
  @ApiConflictResponse({
    type: GoogleConfirmPasswordDto,
    description: 'A password account uses this email; confirm its password',
  })
  async googleCallback(
    @Body() dto: GoogleCallbackDto,
  ): Promise<GoogleSignInResponseDto> {
    const identity = await this.google.finish(dto);
    const result = await this.auth.signInWithGoogle(identity);
    if (result.kind === 'confirmPassword') {
      const body: GoogleConfirmPasswordDto = {
        code: 'GOOGLE_CONFIRM_PASSWORD',
        message:
          'You already have an Aby Socials account with this email. Enter its password once to add Google to it.',
        email: result.user.email,
        ticket: this.google.sealLink(result.user.id, identity.subject),
      };
      throw new ConflictException(body);
    }
    return this.googleResponse(result);
  }

  /** Confirms the password once, adds Google to that account and logs in. */
  @Post('google/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: GoogleSignInResponseDto })
  @ApiUnauthorizedResponse({ description: 'Wrong password' })
  async googleConfirm(
    @Body() dto: GoogleConfirmDto,
  ): Promise<GoogleSignInResponseDto> {
    const { userId, subject } = this.google.openLink(dto.ticket);
    return this.googleResponse(
      await this.auth.confirmGoogleLink(userId, subject, dto.password),
    );
  }

  private googleResponse(result: GoogleSession): GoogleSignInResponseDto {
    const { user, workspace, tokens } = result;
    return {
      user: UserResponseDto.from(user, this.users.roleOf(user)),
      workspace: workspace
        ? WorkspaceResponseDto.from(workspace, WorkspaceRole.Owner)
        : null,
      tokens,
    };
  }

  @Post('signup')
  @ApiCreatedResponse({ type: SignUpResponseDto })
  async signUp(@Body() dto: SignUpDto): Promise<SignUpResponseDto> {
    const { user, workspace, tokens } = await this.auth.signUp(dto);
    return {
      user: UserResponseDto.from(user, this.users.roleOf(user)),
      workspace: WorkspaceResponseDto.from(workspace, WorkspaceRole.Owner),
      tokens,
    };
  }

  @Post('signin')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AuthResponseDto })
  @ApiUnauthorizedResponse({ description: 'Incorrect email or password' })
  async signIn(@Body() dto: SignInDto): Promise<AuthResponseDto> {
    const { user, tokens } = await this.auth.signIn(dto);
    return {
      user: UserResponseDto.from(user, this.users.roleOf(user)),
      tokens,
    };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: AuthTokensDto })
  @ApiUnauthorizedResponse({ description: 'Expired, revoked or reused token' })
  refresh(@Body() dto: RefreshTokenDto): Promise<AuthTokensDto> {
    return this.auth.refresh(dto.refreshToken);
  }

  @Post('signout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  signOut(@Body() dto: RefreshTokenDto): Promise<void> {
    return this.auth.signOut(dto.refreshToken);
  }
}

/** The signed-in user's own profile. */
@ApiTags('auth')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    private readonly workspaces: WorkspacesService,
    private readonly deletion: AccountDeletionService,
    private readonly google: GoogleSignInService,
  ) {}

  /** Deletes the account, its sessions, and workspaces where it is the only member. */
  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(ThrottleGuard)
  @ApiNoContentResponse()
  remove(
    @CurrentUser() user: User,
    @Body() dto: DeleteAccountDto,
  ): Promise<void> {
    return this.deletion.deleteAccount(user.id, dto);
  }

  @Get()
  @ApiOkResponse({ type: MeResponseDto })
  async me(@CurrentUser() user: User): Promise<MeResponseDto> {
    const memberships = await this.workspaces.listForUser(user.id);
    return {
      user: UserResponseDto.from(user, this.users.roleOf(user)),
      signInMethods: await this.users.signInMethods(user.id),
      workspaces: memberships.map((m) =>
        WorkspaceResponseDto.from(m.workspace, m.role),
      ),
    };
  }

  /** Starts adding Google as a way to log in to this account. */
  @Post('google/start')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: GoogleStartResponseDto })
  googleStart(@CurrentUser() user: User): GoogleStartResponseDto {
    return this.google.start(user.id);
  }

  @Post('google')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottleGuard)
  @ApiOkResponse({ type: SignInMethodsDto })
  async linkGoogle(
    @CurrentUser() user: User,
    @Body() dto: GoogleCallbackDto,
  ): Promise<SignInMethodsDto> {
    await this.auth.linkGoogle(
      user.id,
      (await this.google.finish(dto, user.id)).subject,
    );
    return this.users.signInMethods(user.id);
  }

  /** Stops logging in with Google. Needs a password, so the account stays reachable. */
  @Delete('google')
  @ApiOkResponse({ type: SignInMethodsDto })
  async unlinkGoogle(@CurrentUser() user: User): Promise<SignInMethodsDto> {
    await this.auth.unlinkGoogle(user.id);
    return this.users.signInMethods(user.id);
  }

  @Patch()
  @ApiOkResponse({ type: UserResponseDto })
  async update(
    @CurrentUser() user: User,
    @Body() dto: UpdateProfileDto,
  ): Promise<UserResponseDto> {
    const updated = await this.users.updateProfile(user.id, dto);
    return UserResponseDto.from(updated, this.users.roleOf(updated));
  }

  /** Signs out every device and returns fresh tokens for this one. */
  @Post('password')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottleGuard)
  @ApiOkResponse({ type: AuthTokensDto })
  changePassword(
    @CurrentUser() user: User,
    @Body() dto: ChangePasswordDto,
  ): Promise<AuthTokensDto> {
    return this.auth.changePassword(
      user.id,
      dto.currentPassword,
      dto.newPassword,
    );
  }
}
