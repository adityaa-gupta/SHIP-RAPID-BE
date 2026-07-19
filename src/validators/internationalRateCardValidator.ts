import { z } from 'zod';
import {
  INTL_PARTNERS,
  INTL_BILLING_TYPES,
  INTL_CHARGE_BASIS,
  INTL_SHIPMENT_TYPES,
} from '../constants/internationalRates';

const optNum = z.number().nullish();

const zoneSchema = z.object({
  code:       z.string().min(1, 'Zone code is required').trim(),
  label:      z.string().min(1, 'Zone label is required').trim(),
  countries:  z.array(z.string().trim()).default([]),
  isFallback: z.boolean().default(false),
});

const weightSlabSchema = z.object({
  weightFromKg: z.number().min(0),
  weightToKg:   z.number().min(0),
  billingType:  z.enum(INTL_BILLING_TYPES).default('fixed'),
});

const surchargeRuleSchema = z.object({
  enabled: z.boolean().default(false),
  basis:   z.enum(INTL_CHARGE_BASIS).default('flat'),
  value:   z.number().min(0).default(0),
  min:     optNum,
}).nullish();

// rateMatrix[product][zone][slabKey] = number
const rateMatrixSchema = z.record(
  z.string(),
  z.record(z.string(), z.record(z.string(), z.number().min(0))),
);

const baseSchema = z.object({
  name:        z.string().min(1, 'Name is required').trim(),
  partner:     z.enum(INTL_PARTNERS),
  courierId:   z.string().nullish(),
  description: z.string().nullish(),

  currency:  z.string().trim().default('INR'),
  isActive:  z.boolean().default(true),
  isDefault: z.boolean().default(false),

  effectiveFrom: z.coerce.date().default(() => new Date()),
  effectiveTo:   z.coerce.date().nullish(),

  volumetricDivisor: z.number().positive().default(5000),

  zones:       z.array(zoneSchema).default([]),
  products:    z.array(z.string().trim()).min(1, 'At least one product is required').default(['STANDARD']),
  weightSlabs: z.array(weightSlabSchema).default([]),
  rateMatrix:  rateMatrixSchema.default({}),

  allInclusive: z.boolean().default(false),

  fuelSurchargePercent: optNum,
  gstPercent:           optNum,

  pss:                 surchargeRuleSchema,
  goGreen:             surchargeRuleSchema,
  commercialClearance: surchargeRuleSchema,
  csbVCharge:          surchargeRuleSchema,
  oddDimension:        surchargeRuleSchema,
  usInboundFee:        surchargeRuleSchema,
  addressCorrection:   surchargeRuleSchema,
}).refine(
  d => !(d.goGreen?.enabled) || d.partner === 'DHL',
  { message: 'GoGreen charge is only valid for the DHL partner', path: ['goGreen'] },
);

export const createIntlRateCardSchema = baseSchema;

// Partial update — rebuild from the inner object so .partial() works (refine wraps it).
export const updateIntlRateCardSchema = z.object({
  name:        z.string().min(1).trim().optional(),
  partner:     z.enum(INTL_PARTNERS).optional(),
  courierId:   z.string().nullish(),
  description: z.string().nullish(),
  currency:    z.string().trim().optional(),
  isActive:    z.boolean().optional(),
  isDefault:   z.boolean().optional(),
  effectiveFrom: z.coerce.date().optional(),
  effectiveTo:   z.coerce.date().nullish(),
  volumetricDivisor: z.number().positive().optional(),
  zones:       z.array(zoneSchema).optional(),
  products:    z.array(z.string().trim()).min(1).optional(),
  weightSlabs: z.array(weightSlabSchema).optional(),
  rateMatrix:  rateMatrixSchema.optional(),
  allInclusive: z.boolean().optional(),
  fuelSurchargePercent: optNum,
  gstPercent:           optNum,
  pss:                 surchargeRuleSchema,
  goGreen:             surchargeRuleSchema,
  commercialClearance: surchargeRuleSchema,
  csbVCharge:          surchargeRuleSchema,
  oddDimension:        surchargeRuleSchema,
  usInboundFee:        surchargeRuleSchema,
  addressCorrection:   surchargeRuleSchema,
});

export const setActiveSchema = z.object({ isActive: z.boolean() });

// Stateless multi-card quote request (compare-then-select flow).
export const intlQuotesSchema = z.object({
  destinationCountry:        z.string().min(1, 'Destination country is required').trim(),
  destinationPostcode:       z.string().trim().nullish(),
  product:                   z.string().trim().nullish(),
  partner:                   z.enum(INTL_PARTNERS).nullish(), // optional filter
  weightGrams:               z.number().positive('Weight must be > 0'),
  lengthCm:                  z.number().positive().nullish(),
  widthCm:                   z.number().positive().nullish(),
  heightCm:                  z.number().positive().nullish(),
  isCommercial:              z.boolean().default(false),
  shipmentType:              z.enum(INTL_SHIPMENT_TYPES).nullish(),
  hasOddDimension:           z.boolean().default(false),
  addressCorrectionRequired: z.boolean().default(false),
});

// ODA master
export const createOdaSchema = z.object({
  partner:    z.enum(INTL_PARTNERS),
  country:    z.string().min(1).trim(),
  postalCode: z.string().min(1).trim(),
  charge:     z.number().min(0),
  isActive:   z.boolean().default(true),
});

export type CreateIntlRateCardInput = z.infer<typeof createIntlRateCardSchema>;
export type UpdateIntlRateCardInput = z.infer<typeof updateIntlRateCardSchema>;
export type IntlQuotesInput         = z.infer<typeof intlQuotesSchema>;
export type CreateOdaInput          = z.infer<typeof createOdaSchema>;
