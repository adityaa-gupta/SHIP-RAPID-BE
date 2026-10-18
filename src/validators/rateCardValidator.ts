import { z } from 'zod';
import { DELIVERY_TYPES } from '../constants/deliveryTypes';

const zoneMatrixSchema = z.record(z.string(), z.record(z.string(), z.number().min(0)));

export const zoneSchema = z.object({
  name:             z.string().min(1, 'Zone name is required').trim().toUpperCase(),
  label:            z.string().min(1, 'Zone label is required').trim(),
  states:           z.array(z.string().trim()).default([]),
  cityOverrides:    z.array(z.string().trim()).default([]),
  pincodeOverrides: z.array(z.string().trim().regex(/^\d{6}$/, 'Must be 6 digits')).default([]),
  surcharge:        z.boolean().default(false),
  greenTax:         z.boolean().default(false),
});

export type ZoneInput = z.infer<typeof zoneSchema>;

const optNum = z.number().min(0).nullish();

const rateCardBaseSchema = z.object({
  name:         z.string().min(1, 'Name is required').trim(),
  description:  z.string().nullish(),
  isActive:     z.boolean().default(true),
  rateCardType: z.enum(DELIVERY_TYPES, 'Delivery type is required'),

  zones:      z.array(zoneSchema).optional(),
  zoneMatrix: zoneMatrixSchema.optional(),

  codChargeType:  z.enum(['flat', 'percent']).default('percent'),
  codChargeValue: z.number().min(0).default(0),
  codChargeMin:   optNum,
  codChargeMax:   optNum,

  rtoPercent: z.number().min(0).default(75),

  hpJkNeSurcharge:     optNum,
  minFreightPerDocket: optNum,
  docketCharges:       optNum,

  fovPercent: optNum,
  fovMin:     optNum,

  greenTaxPerKg: optNum,
  greenTaxMin:   optNum,

  fuelSurchargePercent: optNum,

  oda1PerKg: optNum,
  oda1Min:   optNum,
  oda2PerKg: optNum,
  oda2Min:   optNum,

  handlingPerKg: optNum,

  mallDeliveryPerKg: optNum,
  mallDeliveryMin:   optNum,

  csdDeliveryPerKg: optNum,
  csdMin:           optNum,

  higherFloorPerKg: optNum,
  higherFloorFlat:  optNum,

  reAttemptPerKg: optNum,
  reAttemptFlat:  optNum,

  demurragePerKg: optNum,
  demurrageMin:   optNum,

  rvpBaseFee:   optNum,
  qcChargeFlat: optNum,

  courierId:   z.string().nullish(),
  endClientId: z.string().nullish(),
});

export const createRateCardSchema = rateCardBaseSchema;
export const updateRateCardSchema  = rateCardBaseSchema.partial().extend({
  name: z.string().min(1, 'Name is required').trim().optional(),
});

export type CreateRateCardInput = z.infer<typeof createRateCardSchema>;
export type UpdateRateCardInput  = z.infer<typeof updateRateCardSchema>;
