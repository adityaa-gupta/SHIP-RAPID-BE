export const ROLES = {
  ADMIN: 'admin',
  END_CLIENT: 'end_client',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];
