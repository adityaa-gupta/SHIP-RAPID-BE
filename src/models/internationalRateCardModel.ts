import mongoose, { Document, Schema } from 'mongoose';
import {
  INTL_PARTNERS,
  INTL_BILLING_TYPES,
  INTL_CHARGE_BASIS,
  type IntlPartner,
  type IntlBillingType,
  type IntlChargeBasis,
} from '../constants/internationalRates';

// A partner-specific zone: a set of destination countries mapped to one zone code.
export interface IIntlZone {
  code:        string;    // partner's own zone key, e.g. 'USA', 'ZONE 7', 'A'
  label:       string;    // human-readable
  countries:   string[];  // destination country names mapped to this zone (case-insensitive match)
  isFallback:  boolean;   // catch-all when no country matches (e.g. UPS 'ZONE 7')
}

// One weight band. `fixed` = flat amount for the band; `per_kg` = rate × chargeableKg.
export interface IIntlWeightSlab {
  weightFromKg: number;   // exclusive lower bound
  weightToKg:   number;   // inclusive upper bound (top slab uses a large sentinel)
  billingType:  IntlBillingType;
}

// A conditional surcharge (FSC handled separately as a %).
export interface ISurchargeRule {
  enabled: boolean;
  basis:   IntlChargeBasis;
  value:   number;
  min:     number | null;
}

// rateMatrix[product][zoneCode][slabKey] = amount (fixed) OR ₹/kg (per_kg).
// slabKey is the slab's weightToKg rendered as a string, e.g. "0.5", "1", "2".
export type IntlRateMatrix = Record<string, Record<string, Record<string, number>>>;

export interface IInternationalRateCard extends Document {
  name:        string;
  partner:     IntlPartner;
  courierId?:  mongoose.Types.ObjectId | null;
  description?: string | null;

  currency:  string;
  isActive:  boolean;
  isDefault: boolean;

  effectiveFrom: Date;
  effectiveTo:   Date | null;

  volumetricDivisor: number;

  zones:       IIntlZone[];
  products:    string[];
  weightSlabs: IIntlWeightSlab[];
  rateMatrix:  IntlRateMatrix;

  // When true the stored rates already include fuel/GST/surcharges (e.g. GPX).
  allInclusive: boolean;

  fuelSurchargePercent: number | null;
  gstPercent:           number | null;

  pss:                 ISurchargeRule | null;
  goGreen:             ISurchargeRule | null;  // DHL only
  commercialClearance: ISurchargeRule | null;
  csbVCharge:          ISurchargeRule | null;
  oddDimension:        ISurchargeRule | null;
  usInboundFee:        ISurchargeRule | null;  // USA only
  addressCorrection:   ISurchargeRule | null;

  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const zoneSchema = new Schema<IIntlZone>(
  {
    code:       { type: String, required: true, trim: true },
    label:      { type: String, required: true, trim: true },
    countries:  { type: [String], default: [] },
    isFallback: { type: Boolean, default: false },
  },
  { _id: false },
);

const weightSlabSchema = new Schema<IIntlWeightSlab>(
  {
    weightFromKg: { type: Number, required: true },
    weightToKg:   { type: Number, required: true },
    billingType:  { type: String, enum: INTL_BILLING_TYPES, default: 'fixed' },
  },
  { _id: false },
);

const surchargeRuleSchema = new Schema<ISurchargeRule>(
  {
    enabled: { type: Boolean, default: false },
    basis:   { type: String, enum: INTL_CHARGE_BASIS, default: 'flat' },
    value:   { type: Number, default: 0 },
    min:     { type: Number, default: null },
  },
  { _id: false },
);

const internationalRateCardSchema = new Schema<IInternationalRateCard>(
  {
    name:        { type: String, required: true, trim: true },
    partner:     { type: String, enum: INTL_PARTNERS, required: true },
    courierId:   { type: Schema.Types.ObjectId, ref: 'Courier', default: null },
    description: { type: String, default: null },

    currency:  { type: String, default: 'INR' },
    isActive:  { type: Boolean, default: true },
    isDefault: { type: Boolean, default: false },

    effectiveFrom: { type: Date, required: true, default: () => new Date() },
    effectiveTo:   { type: Date, default: null },

    volumetricDivisor: { type: Number, default: 5000 },

    zones:       { type: [zoneSchema], default: [] },
    products:    { type: [String], default: ['STANDARD'] },
    weightSlabs: { type: [weightSlabSchema], default: [] },
    rateMatrix:  { type: Schema.Types.Mixed, default: {} },

    allInclusive: { type: Boolean, default: false },

    fuelSurchargePercent: { type: Number, default: null },
    gstPercent:           { type: Number, default: null },

    pss:                 { type: surchargeRuleSchema, default: null },
    goGreen:             { type: surchargeRuleSchema, default: null },
    commercialClearance: { type: surchargeRuleSchema, default: null },
    csbVCharge:          { type: surchargeRuleSchema, default: null },
    oddDimension:        { type: surchargeRuleSchema, default: null },
    usInboundFee:        { type: surchargeRuleSchema, default: null },
    addressCorrection:   { type: surchargeRuleSchema, default: null },

    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

internationalRateCardSchema.index({ partner: 1, isActive: 1, effectiveFrom: -1 });
internationalRateCardSchema.index({ isDefault: 1, isActive: 1, deletedAt: 1 });
internationalRateCardSchema.index({ deletedAt: 1 });

export const InternationalRateCard = mongoose.model<IInternationalRateCard>(
  'InternationalRateCard',
  internationalRateCardSchema,
);
