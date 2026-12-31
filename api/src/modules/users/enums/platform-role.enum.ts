/**
 * What someone can do across all of Aby Socials (not inside one workspace).
 * `super_admin` is never stored: it's whoever signs in with SUPER_ADMIN_EMAIL.
 */
export enum PlatformRole {
  User = 'user',
  Admin = 'admin',
  SuperAdmin = 'super_admin',
}

export const isPlatformAdmin = (role: PlatformRole) =>
  role === PlatformRole.Admin || role === PlatformRole.SuperAdmin;
