export const ROLES = {
  ADMIN: 'admin',            // Super admin — always has every permission
  STAFF: 'staff',            // Admin-panel user limited to the permissions of their AdminRole
  END_CLIENT: 'end_client',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];
