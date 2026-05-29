import { z } from 'zod';

export const updateDeliveryTypeSchema = z.object({
  isActive:    z.boolean().optional(),
  description: z.string().trim().optional(),
  config: z.object({
    maxWeightKg: z.number().min(0).nullish(),
    minWeightKg: z.number().min(0).nullish(),
  }).optional(),
});

export const addPincodeSchema = z.object({
  pincode: z.string().regex(/^\d{6}$/, 'Pincode must be exactly 6 digits'),
});

export const updatePincodeSchema = z.object({
  isActive:       z.boolean().optional(),
  serviceability: z.enum(['FM + LM', 'FM Only', 'LM Only']).optional(),
  prepaid:        z.boolean().optional(),
  cod:            z.boolean().optional(),
  fmCenter:       z.string().trim().optional(),
  lmCenter:       z.string().trim().optional(),
});

export type UpdateDeliveryTypeInput = z.infer<typeof updateDeliveryTypeSchema>;
export type AddPincodeInput         = z.infer<typeof addPincodeSchema>;
export type UpdatePincodeInput      = z.infer<typeof updatePincodeSchema>;
