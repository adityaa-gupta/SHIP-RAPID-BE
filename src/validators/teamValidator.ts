import { z } from 'zod';
import { isPermission, withRequired, type Permission } from '../constants/permissions';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

export const idParamSchema = z.object({ id: objectId });

export const roleSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(50),
  description: z.string().trim().max(200).default(''),
  permissions: z
    .array(z.string())
    .min(1, 'Select at least one permission')
    .refine((keys) => keys.every(isPermission), 'Unknown permission')
    .transform((keys) => withRequired(keys as Permission[])),
});

export const inviteMemberSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Invalid email address').toLowerCase(),
  roleId: objectId,
});

export const memberRoleSchema = z.object({ roleId: objectId });

export const memberStatusSchema = z.object({ active: z.boolean() });

export type RoleInput = z.infer<typeof roleSchema>;
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;
