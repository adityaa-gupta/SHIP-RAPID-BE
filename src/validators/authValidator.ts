import { z } from 'zod';

const passwordRegex =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;

export const registerSchema = z.object({
  email: z.string().email({ message: 'Invalid email address' }).toLowerCase(),
  password: z.string().regex(passwordRegex, {
    message:
      'Password must be at least 8 characters and include an uppercase letter, lowercase letter, number, and special character',
  }),
});

export const loginSchema = z.object({
  email: z.string().email({ message: 'Invalid email address' }).toLowerCase(),
  password: z.string().min(1, { message: 'Password is required' }),
});

export const updateProfileSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(100).optional(),
  mobile: z
    .string()
    .regex(/^\+\d{1,4}\s\d{6,14}$/, 'Enter a valid mobile number (e.g. +91 9876543210)')
    .optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email({ message: 'Invalid email address' }).toLowerCase(),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Token is required'),
  newPassword: z.string().regex(passwordRegex, {
    message:
      'Password must be at least 8 characters and include an uppercase letter, lowercase letter, number, and special character',
  }),
});

export const acceptInviteSchema = z.object({
  token: z.string().min(1, 'Token is required'),
  password: z.string().regex(passwordRegex, {
    message:
      'Password must be at least 8 characters and include an uppercase letter, lowercase letter, number, and special character',
  }),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
