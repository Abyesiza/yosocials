import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  PasswordHasher,
  RefreshTokenError,
  TokenService,
  type TokenPair,
} from '@nestjs/authentication';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { User } from '../users/entities/user.entity.js';
import { UsersService } from '../users/users.service.js';
import type { Workspace } from '../workspaces/entities/workspace.entity.js';
import { WorkspacesService } from '../workspaces/workspaces.service.js';
import type { AuthTokensDto, SignInDto, SignUpDto } from './dto/auth.dto.js';
import type { GoogleIdentity } from './google/google-sign-in.service.js';

const INVALID_CREDENTIALS = 'That email or password doesn’t match. Try again.';
const GOOGLE_ONLY =
  'This account logs in with Google. Choose Continue with Google, or set a password from your profile.';

export interface GoogleSession {
  kind: 'signedIn';
  user: User;
  workspace: Workspace | null;
  tokens: AuthTokensDto;
}

/** `confirmPassword`: a password account already uses this email; its owner must confirm. */
export type GoogleSignIn =
  GoogleSession | { kind: 'confirmPassword'; user: User };

@Injectable()
export class AuthService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly users: UsersService,
    private readonly workspaces: WorkspacesService,
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokenService,
  ) {}

  /** Creates the user and their first workspace together, then signs in. */
  async signUp(
    dto: SignUpDto,
  ): Promise<{ user: User; workspace: Workspace; tokens: AuthTokensDto }> {
    const passwordHash = await this.hasher.hash(dto.password);
    const { user, workspace } = await this.dataSource.transaction(async (m) => {
      const user = await this.users.create(m, {
        email: dto.email,
        name: dto.name,
        passwordHash,
      });
      const workspace = await this.workspaces.createOwned(
        m,
        user.id,
        dto.workspaceName ?? `${dto.name}'s workspace`,
      );
      return { user, workspace };
    });
    return { user, workspace, tokens: await this.issue(user.id) };
  }

  async signIn(dto: SignInDto): Promise<{ user: User; tokens: AuthTokensDto }> {
    const found = await this.users.findByEmailWithPassword(dto.email);
    // verify() checks a dummy hash when the user doesn't exist, so the
    // response time doesn't reveal which emails are registered.
    const valid = await this.hasher.verify(dto.password, found?.passwordHash);
    // Sign-up already tells whether an email is taken, so this reveals nothing new.
    if (found && !found.passwordHash)
      throw new UnauthorizedException(GOOGLE_ONLY);
    if (!found?.passwordHash || !valid)
      throw new UnauthorizedException(INVALID_CREDENTIALS);

    if (this.hasher.needsRehash(found.passwordHash)) {
      await this.users.setPasswordHash(
        found.id,
        await this.hasher.hash(dto.password),
      );
    }
    await this.users.touchSignIn(found.id);
    const user = await this.users.findByIdOrFail(found.id);
    return { user, tokens: await this.issue(user.id) };
  }

  /**
   * Logs in with a verified Google account, signing up on first use. When a
   * password account already uses the email, its owner confirms the password
   * once before Google is linked: we never verified that email ourselves.
   */
  async signInWithGoogle(identity: GoogleIdentity): Promise<GoogleSignIn> {
    const known = await this.users.findByGoogleId(identity.subject);
    if (known) return this.googleSession(known.id, null);

    const existing = await this.users.findByEmailWithPassword(identity.email);
    if (existing) {
      if (!existing.passwordHash) {
        throw new ConflictException(
          'This email already logs in with a different Google account. Choose that Google account.',
        );
      }
      return { kind: 'confirmPassword', user: existing };
    }
    const { user, workspace } = await this.dataSource.transaction(async (m) => {
      const user = await this.users.create(m, {
        email: identity.email,
        name: identity.name,
        passwordHash: null,
        googleId: identity.subject,
      });
      const workspace = await this.workspaces.createOwned(
        m,
        user.id,
        `${identity.name}'s workspace`,
      );
      return { user, workspace };
    });
    return this.googleSession(user.id, workspace);
  }

  /** Links Google to the account using its email once the owner enters the password, then logs in. */
  async confirmGoogleLink(
    userId: string,
    subject: string,
    password: string,
  ): Promise<GoogleSession> {
    const hash = await this.users.getPasswordHash(userId);
    const valid = await this.hasher.verify(password, hash);
    if (!hash || !valid) {
      throw new UnauthorizedException(
        'That password doesn’t match this account. Try again.',
      );
    }
    await this.linkGoogle(userId, subject);
    return this.googleSession(userId, null);
  }

  private async googleSession(
    userId: string,
    workspace: Workspace | null,
  ): Promise<GoogleSession> {
    await this.users.touchSignIn(userId);
    return {
      kind: 'signedIn',
      user: await this.users.findByIdOrFail(userId),
      workspace,
      tokens: await this.issue(userId, 'google'),
    };
  }

  /** Lets a logged-in user also log in with this Google account. */
  async linkGoogle(userId: string, subject: string): Promise<void> {
    const owner = await this.users.findByGoogleId(subject);
    if (owner && owner.id !== userId) {
      throw new ConflictException(
        'This Google account already logs in to another Aby Socials account. Choose a different Google account.',
      );
    }
    await this.users.setGoogleId(userId, subject);
  }

  async unlinkGoogle(userId: string): Promise<void> {
    if (!(await this.users.signInMethods(userId)).password) {
      throw new BadRequestException(
        'Set a password first, so you can still log in without Google.',
      );
    }
    await this.users.setGoogleId(userId, null);
  }

  /** Rotates a refresh token. Reusing a spent one signs out that device. */
  async refresh(refreshToken: string): Promise<AuthTokensDto> {
    try {
      return this.toDto(await this.tokens.refresh(refreshToken));
    } catch (error) {
      if (error instanceof RefreshTokenError) {
        throw new UnauthorizedException(
          'Your session has expired. Log in again.',
        );
      }
      throw error;
    }
  }

  /** Signs out one device. Unknown tokens are ignored (RFC 7009). */
  async signOut(refreshToken: string): Promise<void> {
    await this.tokens.revoke(refreshToken);
  }

  /** Changes (or, for Google-only accounts, sets) the password and signs out every other device. */
  async changePassword(
    userId: string,
    currentPassword: string | undefined,
    newPassword: string,
  ): Promise<AuthTokensDto> {
    const hash = await this.users.getPasswordHash(userId);
    if (hash && !(await this.hasher.verify(currentPassword ?? '', hash))) {
      // 400, not 401: the session is fine, only the typed password is wrong,
      // and clients treat 401 as "signed out".
      throw new BadRequestException(
        'Your current password doesn’t match. Try again.',
      );
    }
    await this.users.setPasswordHash(
      userId,
      await this.hasher.hash(newPassword),
    );
    await this.tokens.revokeAll(userId);
    return this.issue(userId);
  }

  private async issue(
    userId: string,
    method: 'password' | 'google' = 'password',
  ): Promise<AuthTokensDto> {
    return this.toDto(
      await this.tokens.issue(
        userId,
        method === 'password'
          ? { method, claims: { amr: ['pwd'] } }
          : { method },
      ),
    );
  }

  private toDto(pair: TokenPair): AuthTokensDto {
    return {
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
      expiresIn: pair.expiresIn,
      tokenType: 'Bearer',
    };
  }
}
