import { z } from 'zod';
import { DELIVERY_TYPES } from '../constants/deliveryTypes';
import { ORDER_STATUS } from '../constants/order';
import { INTERNATIONAL_SUBTYPES, DOCUMENT_TYPES } from '../constants/internationalShipment';

const ORDER_STATUS_VALUES         = Object.values(ORDER_STATUS) as [string, ...string[]];
const INTERNATIONAL_SUBTYPE_VALUES = Object.values(INTERNATIONAL_SUBTYPES) as [string, ...string[]];
const DOCUMENT_TYPE_VALUES         = Object.values(DOCUMENT_TYPES) as [string, ...string[]];

// Helper: treat a blank form field or Excel cell as absent before optional checks
const emptyToUndefined = (v: unknown) => (v === '' ? undefined : v);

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
  phone:       z.preprocess(emptyToUndefined, z.string().regex(/^\d{10}$/, 'Pickup phone must be 10 digits').optional()),
  email:       z.preprocess(emptyToUndefined, z.string().trim().email('Invalid pickup email').optional()),
  line1:       z.string().min(1, 'Pickup address is required').trim(),
  line2:       z.string().optional(),
  city:        z.string().min(1, 'Pickup city is required').trim(),
  state:       z.string().min(1, 'Pickup state is required').trim(),
  pincode:     z.string().regex(/^\d{6}$/, 'Pickup pincode must be 6 digits'),
  country:     z.string().optional().default('India'),
});

const dimensionsSchema = z.object({
  length: z.number({ error: 'Length is required' }).positive('Length must be > 0'),
  width:  z.number({ error: 'Width is required' }).positive('Width must be > 0'),
  height: z.number({ error: 'Height is required' }).positive('Height must be > 0'),
});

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
  qcRequired:   z.boolean().optional().default(false),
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
  length_cm:         z.coerce.number().positive('length_cm must be > 0'),
  width_cm:          z.coerce.number().positive('width_cm must be > 0'),
  height_cm:         z.coerce.number().positive('height_cm must be > 0'),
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
  shipmentType:    z.enum(['forward', 'reverse']).optional(),
  qcRequired:      z.boolean().optional(),
  // admin-only — if present, use this client's rate card
  endClientId:     z.string().optional(),
});

export const dispatchOrderSchema = z.object({
  partnerId: z.string().regex(/^[a-f\d]{24}$/i, 'Select a delivery partner'),
  courierId: z.number().int().positive().nullish(),   // omit = partner picks
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(ORDER_STATUS_VALUES, 'Invalid order status'),
  note:   z.string().trim().min(1, 'Note is required').max(500, 'Note must be 500 chars or fewer'),
  // Only for CANCELLED: the shipment was already cancelled in the courier's portal.
  skipCourier: z.boolean().optional(),
});

// One row of a bulk status-update spreadsheet (snake_case matches the columns).
// Excel blank cells arrive as '' — preprocess note to undefined so .max() is happy.
export const bulkStatusRowSchema = z.object({
  order_number: z.string().trim().min(1, 'order_number is required'),
  status:       z.enum(ORDER_STATUS_VALUES, 'Invalid status'),
  note:         z.preprocess((v) => (v === '' ? undefined : v),
                  z.string().trim().max(500, 'Note must be 500 chars or fewer').optional()),
});
export type BulkStatusRow = z.infer<typeof bulkStatusRowSchema>;

// ── International booking schemas ────────────────────────────────────────────

const lineItemSchema = z.object({
  description:  z.string().min(1, 'Description is required').trim(),
  hsnCode:      z.string().min(1, 'HSN code is required').trim(),
  noOfBoxes:    z.number().int().positive('No. of boxes must be > 0'),
  units:        z.number().int().positive('Units must be > 0'),
  unitPrice:    z.number().positive('Unit price must be > 0'),
  weightGrams:  z.number().positive('Weight must be > 0'),
  dimensions:   dimensionsSchema,
});

const shipperSchema = z.object({
  name:           z.string().min(1, 'Shipper name is required').trim(),
  line1:          z.string().min(1, 'Shipper address is required').trim(),
  line2:          z.string().optional(),
  city:           z.string().min(1, 'Shipper city is required').trim(),
  state:          z.string().min(1, 'Shipper state is required').trim(),
  pincode:        z.string().regex(/^\d{6}$/, 'Shipper pincode must be 6 digits'),
  country:        z.string().optional().default('India'),
  mobile:         z.string().regex(/^\d{10}$/, 'Shipper mobile must be 10 digits'),
  email:          z.string().email('Invalid shipper email'),
  aadhaarNumber:  z.string().regex(/^\d{12}$/, 'Aadhaar must be 12 digits'),
});

const consigneeSchema = z.object({
  name:        z.string().min(1, 'Consignee name is required').trim(),
  line1:       z.string().min(1, 'Consignee address is required').trim(),
  line2:       z.string().optional(),
  city:        z.string().min(1, 'Consignee city is required').trim(),
  state:       z.string().optional(),
  postalCode:  z.string().min(1, 'Postal code is required').trim(),
  countryIso2: z.string().regex(/^[A-Za-z]{2}$/, 'Country must be a 2-letter ISO code'),
  mobile:      z.string().min(5, 'Mobile is required').trim(),
  email:       z.string().email('Invalid consignee email'),
});

const invoiceSchema = z.object({
  number:       z.string().min(1, 'Invoice number is required').trim(),
  date:         z.coerce.date({ error: 'Invoice date is required' }),
  description:  z.string().min(1, 'Invoice description is required').trim(),
  totalBoxes:   z.number().int().positive().optional(),   // server recomputes
  totalAmount:  z.number().positive().optional(),         // server recomputes
  isGstInvoice: z.boolean(),
  lutNumber:    z.string().trim().optional(),
}).superRefine((inv, ctx) => {
  // LUT number is mandatory for Non-GST invoices.
  if (inv.isGstInvoice === false && !inv.lutNumber) {
    ctx.addIssue({ code: 'custom', path: ['lutNumber'], message: 'LUT number is required for Non-GST invoices' });
  }
});

export const internationalOrderSchema = z.object({
  paymentMode:          z.enum(['cod', 'prepaid']),
  codAmount:            z.number().min(0).default(0),

  internationalSubtype: z.enum(INTERNATIONAL_SUBTYPE_VALUES, 'Invalid international subtype'),

  shipper:              shipperSchema,
  consignee:            consigneeSchema,
  lineItems:            z.array(lineItemSchema).min(1, 'At least one line item is required'),
  invoice:              invoiceSchema,
  hasDangerousGoods:    z.boolean(),

  sku:                  z.string().optional(),
  channelName:          z.string().optional(),
  notes:                z.string().optional(),

  // Selected international rate card (compare-then-select). Optional so the
  // booking still works if the user skips pricing.
  selectedRateCardId:   z.string().optional(),
  selectedPartner:      z.string().optional(),
  selectedProduct:      z.string().optional(),
  selectedFreightTotal: z.number().optional(),
});

export const adminInternationalOrderSchema = internationalOrderSchema.extend({
  endClientId: z.string().min(1, 'Client is required'),
});

export const uploadDocumentSchema = z.object({
  type: z.enum(DOCUMENT_TYPE_VALUES, 'Invalid document type'),
});

// ── Bulk international upload ─────────────────────────────────────────────────
// One row = one international order with a single line item. Documents, rate
// selection and submit happen per-order afterward (rows create NEW_ORDER drafts).
// The flat snake_case columns below are reshaped into `internationalOrderSchema`
// input, then validated by it (reusing all its field-level rules).

export const BULK_INTERNATIONAL_COLUMNS = [
  'payment_mode', 'cod_amount', 'subtype',
  'shipper_name', 'shipper_line1', 'shipper_line2', 'shipper_city', 'shipper_state',
  'shipper_pincode', 'shipper_mobile', 'shipper_email', 'shipper_aadhaar',
  'consignee_name', 'consignee_line1', 'consignee_line2', 'consignee_city', 'consignee_state',
  'consignee_postal_code', 'consignee_country_iso2', 'consignee_mobile', 'consignee_email',
  'product_description', 'hsn_code', 'no_of_boxes', 'units', 'unit_price', 'weight_grams',
  'length_cm', 'width_cm', 'height_cm',
  'invoice_number', 'invoice_date', 'invoice_description', 'is_gst_invoice', 'lut_number',
  'has_dangerous_goods', 'sku', 'channel_name', 'notes',
] as const;

const str = (v: unknown): string => (v == null ? '' : String(v).trim());
const strOpt = (v: unknown): string | undefined => { const s = str(v); return s === '' ? undefined : s; };
const num = (v: unknown): number | undefined => { const s = str(v); if (s === '') return undefined; const n = Number(s); return Number.isNaN(n) ? undefined : n; };
const bool = (v: unknown): boolean => ['true', 'yes', 'y', '1', 'gst'].includes(str(v).toLowerCase());

/** Reshape one flat spreadsheet row into internationalOrderSchema input (single line item). */
export function mapBulkInternationalRow(raw: Record<string, unknown>): unknown {
  const gst = ['true', 'yes', 'y', '1', 'gst'].includes(str(raw.is_gst_invoice).toLowerCase());
  return {
    paymentMode:          strOpt(raw.payment_mode) ?? 'prepaid',
    codAmount:            num(raw.cod_amount) ?? 0,
    internationalSubtype: strOpt(raw.subtype),
    shipper: {
      name: str(raw.shipper_name), line1: str(raw.shipper_line1), line2: strOpt(raw.shipper_line2),
      city: str(raw.shipper_city), state: str(raw.shipper_state), pincode: str(raw.shipper_pincode),
      country: 'India', mobile: str(raw.shipper_mobile), email: str(raw.shipper_email),
      aadhaarNumber: str(raw.shipper_aadhaar),
    },
    consignee: {
      name: str(raw.consignee_name), line1: str(raw.consignee_line1), line2: strOpt(raw.consignee_line2),
      city: str(raw.consignee_city), state: strOpt(raw.consignee_state),
      postalCode: str(raw.consignee_postal_code), countryIso2: str(raw.consignee_country_iso2),
      mobile: str(raw.consignee_mobile), email: str(raw.consignee_email),
    },
    lineItems: [{
      description: str(raw.product_description), hsnCode: str(raw.hsn_code),
      noOfBoxes: num(raw.no_of_boxes), units: num(raw.units), unitPrice: num(raw.unit_price),
      weightGrams: num(raw.weight_grams),
      dimensions: { length: num(raw.length_cm), width: num(raw.width_cm), height: num(raw.height_cm) },
    }],
    invoice: {
      number: str(raw.invoice_number), date: str(raw.invoice_date), description: str(raw.invoice_description),
      isGstInvoice: gst, lutNumber: strOpt(raw.lut_number),
    },
    hasDangerousGoods: bool(raw.has_dangerous_goods),
    sku: strOpt(raw.sku), channelName: strOpt(raw.channel_name), notes: strOpt(raw.notes),
  };
}

export type UpdateOrderStatusInput      = z.infer<typeof updateOrderStatusSchema>;
export type InternationalOrderInput     = z.infer<typeof internationalOrderSchema>;
export type AdminInternationalOrderInput = z.infer<typeof adminInternationalOrderSchema>;
export type UploadDocumentInput          = z.infer<typeof uploadDocumentSchema>;
export type CreateOrderInput      = z.infer<typeof createOrderSchema>;
export type AdminCreateOrderInput = z.infer<typeof adminCreateOrderSchema>;
export type BulkOrderRow          = z.infer<typeof bulkOrderRowSchema>;
export type EstimateRateInput     = z.infer<typeof estimateRateSchema>;
