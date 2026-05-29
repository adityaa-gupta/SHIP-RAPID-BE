import { z } from 'zod';
import { DELIVERY_TYPES } from '../constants/deliveryTypes';

const addressSchema = z.object({
  line1:   z.string().min(1, 'Address is required').trim(),
  line2:   z.string().optional(),
  city:    z.string().min(1, 'City is required').trim(),
  state:   z.string().min(1, 'State is required').trim(),
  pincode: z.string().regex(/^\d{6}$/, 'Pincode must be 6 digits'),
  country: z.string().optional().default('India'),
});

const pickupSchema = z.object({
  companyName: z.string().trim().optional(),
  phone:       z.string().regex(/^\d{10}$/, 'Pickup phone must be 10 digits').optional(),
  email:       z.string().email('Invalid pickup email').optional(),
  line1:       z.string().min(1, 'Pickup address is required').trim(),
  line2:       z.string().optional(),
  city:        z.string().min(1, 'Pickup city is required').trim(),
  state:       z.string().min(1, 'Pickup state is required').trim(),
  pincode:     z.string().regex(/^\d{6}$/, 'Pickup pincode must be 6 digits'),
  country:     z.string().optional().default('India'),
});

const dimensionsSchema = z.object({
  length: z.number().min(0.1).optional(),
  width:  z.number().min(0.1).optional(),
  height: z.number().min(0.1).optional(),
}).optional();

export const createOrderSchema = z.object({
  // Delivery type — drives rate card selection
  orderType: z.enum(DELIVERY_TYPES, 'Delivery type is required'),

  // Payment
  paymentMode: z.enum(['cod', 'prepaid']),
  orderAmount: z.number().min(1, 'Order amount is required'),
  codAmount:   z.number().min(0).default(0),

  // Origin
  pickup: pickupSchema,

  // Destination
  recipient: z.object({
    name:    z.string().min(1, 'Recipient name is required').trim(),
    phone:   z.string().regex(/^\d{10}$/, 'Enter a valid 10-digit phone number'),
    address: addressSchema,
  }),

  // Package
  package: z.object({
    weightGrams:  z.number().min(1, 'Weight must be at least 1g'),
    dimensions:   dimensionsSchema,
    description:  z.string().optional(),
    description2: z.string().optional(),
  }),

  // Shipment metadata
  sku:          z.string().optional(),
  channelName:  z.string().optional(),
  shipmentType: z.enum(['forward', 'reverse']).default('forward'),
  noOfBoxes:    z.number().int().min(1).default(1),

  // Product info
  productValue:    z.number().min(0).optional(),
  hsnCode:         z.string().optional(),
  productCategory: z.string().optional(),
  unitOfProduct:   z.number().int().min(1).optional(),

  // International
  csbType: z.enum(['CSB-4', 'CSB-5']).optional(),
});

// Admin placing order for a client — same fields + endClientId
export const adminCreateOrderSchema = createOrderSchema.extend({
  endClientId: z.string().min(1, 'Client is required'),
});

// Helper: treat empty string from Excel as absent (undefined) before optional checks
const emptyToUndefined = (v: unknown) => (v === '' ? undefined : v);

// Flat row schema used for Excel/CSV bulk upload parsing
export const bulkOrderRowSchema = z.object({
  // Delivery type
  delivery_type: z.enum(DELIVERY_TYPES, 'delivery_type must be one of: b2b, b2c, sdd, ndd, hyperlocal, international'),

  // Pickup / consignor
  pickup_company_name: z.string().optional().default(''),
  pickup_phone:        z.preprocess(emptyToUndefined, z.string().regex(/^\d{10}$/, 'Pickup phone must be 10 digits').optional()),
  pickup_email:        z.preprocess(emptyToUndefined, z.string().email('Invalid pickup email').optional()),
  pickup_line1:        z.string().min(1, 'Pickup address is required').trim(),
  pickup_line2:        z.string().optional().default(''),
  pickup_city:         z.string().min(1, 'Pickup city is required').trim(),
  pickup_state:        z.string().min(1, 'Pickup state is required').trim(),
  pickup_pincode:      z.string().regex(/^\d{6}$/, 'Pickup pincode must be 6 digits'),
  pickup_country:      z.string().optional().default('India'),

  // Consignee / recipient
  recipient_name:    z.string().min(1, 'Recipient name is required').trim(),
  recipient_phone:   z.string().regex(/^\d{10}$/, 'Phone must be 10 digits'),

  // Delivery address
  address_line1:     z.string().min(1, 'Delivery address is required').trim(),
  address_line2:     z.string().optional().default(''),
  city:              z.string().min(1, 'City is required').trim(),
  state:             z.string().min(1, 'State is required').trim(),
  pincode:           z.string().regex(/^\d{6}$/, 'Pincode must be 6 digits'),
  country:           z.string().optional().default('India'),

  // Package
  weight_grams:      z.coerce.number().min(1, 'Weight must be at least 1g'),
  length_cm:         z.coerce.number().min(0).optional().default(0),
  width_cm:          z.coerce.number().min(0).optional().default(0),
  height_cm:         z.coerce.number().min(0).optional().default(0),
  no_of_boxes:       z.coerce.number().int().min(1).optional().default(1),

  // Payment
  payment_mode:      z.preprocess(emptyToUndefined, z.enum(['cod', 'prepaid']).default('prepaid')),
  product_value:     z.coerce.number().min(1, 'Product value must be > 0'),
  cod_amount:        z.coerce.number().min(0).default(0),

  // Product
  description:       z.string().optional().default(''),
  description2:      z.string().optional().default(''),
  hsn_code:          z.string().optional().default(''),
  product_category:  z.string().optional().default(''),
  unit_of_product:   z.coerce.number().int().min(1).optional().default(1),

  // Metadata
  sku:               z.string().optional().default(''),
  channel_name:      z.string().optional().default(''),
  shipment_type:     z.preprocess(emptyToUndefined, z.enum(['forward', 'reverse']).default('forward')),

  // International
  csb_type:          z.preprocess(emptyToUndefined, z.enum(['CSB-4', 'CSB-5']).optional()),
});

export const estimateRateSchema = z.object({
  orderType:       z.enum(DELIVERY_TYPES, 'Delivery type is required'),
  pickupPincode:   z.string().regex(/^\d{6}$/, 'Pickup pincode must be 6 digits'),
  deliveryPincode: z.string().regex(/^\d{6}$/, 'Delivery pincode must be 6 digits'),
  weightGrams:     z.number().min(1, 'Weight must be at least 1g'),
  lengthCm:        z.number().min(0).optional(),
  widthCm:         z.number().min(0).optional(),
  heightCm:        z.number().min(0).optional(),
  orderAmount:     z.number().min(0).optional(),
  paymentMode:     z.enum(['cod', 'prepaid']).optional(),
  codAmount:       z.number().min(0).optional(),
  // admin-only — if present, use this client's rate card
  endClientId:     z.string().optional(),
});

export type CreateOrderInput      = z.infer<typeof createOrderSchema>;
export type AdminCreateOrderInput = z.infer<typeof adminCreateOrderSchema>;
export type BulkOrderRow          = z.infer<typeof bulkOrderRowSchema>;
export type EstimateRateInput     = z.infer<typeof estimateRateSchema>;
