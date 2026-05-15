import { z } from 'zod';

export const inviteClientSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(100).trim(),
  email: z.string().email('Invalid email address').toLowerCase(),
});

export type InviteClientInput = z.infer<typeof inviteClientSchema>;
