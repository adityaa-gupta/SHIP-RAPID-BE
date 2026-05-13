export const STATUS = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  ON_HOLD: 'on_hold',
  INACTIVE: 'inactive',
} as const;

export type UserStatus = (typeof STATUS)[keyof typeof STATUS];
