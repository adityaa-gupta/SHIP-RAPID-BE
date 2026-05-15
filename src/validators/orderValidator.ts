import { z } from 'zod';

const addressSchema = z.object({
  line1:   z.string().min(1, 'Address is required').trim(),
  line2:   z.string().optional(),
  city:    z.string().min(1, 'City is required').trim(),
  state:   z.string().min(1, 'State is required').trim(),
  pincode: z.string().regex(/^\d{6}$/, 'Pincode must be 6 digits'),
});

export const createOrderSchema = z.object({
  paymentMode: z.enum(['cod', 'prepaid']),
  orderAmount: z.number().min(1, 'Order amount is required'),
  codAmount:   z.number().min(0).default(0),
  recipient: z.object({
    name:    z.string().min(1, 'Recipient name is required').trim(),
    phone:   z.string().regex(/^\d{10}$/, 'Enter a valid 10-digit phone number'),
    address: addressSchema,
  }),
  package: z.object({
    weightGrams: z.number().min(1, 'Weight must be at least 1g'),
    description: z.string().optional(),
  }),
  notes: z.string().optional(),
});

// Admin placing order for a client — same fields + endClientId
export const adminCreateOrderSchema = createOrderSchema.extend({
  endClientId: z.string().min(1, 'Client is required'),
});

// Flat row schema used for Excel bulk upload parsing
export const bulkOrderRowSchema = z.object({
  recipient_name:  z.string().min(1, 'Recipient name is required').trim(),
  recipient_phone: z.string().regex(/^\d{10}$/, 'Phone number must be exactly 10 digits'),
  address_line1:   z.string().min(1, 'Address line 1 is required').trim(),
  address_line2:   z.string().optional().default(''),
  city:            z.string().min(1, 'City is required').trim(),
  state:           z.string().min(1, 'State is required').trim(),
  pincode:         z.string().regex(/^\d{6}$/, 'Pincode must be exactly 6 digits'),
  weight_grams:    z.coerce.number().min(1, 'Weight must be at least 1g'),
  order_type:      z.enum(['cod', 'prepaid']).default('prepaid'),
  order_amount:    z.coerce.number().min(1, 'Order amount must be greater than 0'),
  description:     z.string().optional().default(''),
  cod_amount:      z.coerce.number().min(0).default(0),
  notes:           z.string().optional().default(''),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type AdminCreateOrderInput = z.infer<typeof adminCreateOrderSchema>;
export type BulkOrderRow = z.infer<typeof bulkOrderRowSchema>;
