import mongoose, { Document, Schema } from 'mongoose';
import { DELIVERY_TYPES, type DeliveryType } from '../constants/deliveryTypes';

// 14 B2B zones (C1, C2, E1, E2, N1, N2, N3, NE1, NE2, S1, S2, S3, W1, W2)
export const B2B_ZONES = ['C1', 'C2', 'E1', 'E2', 'N1', 'N2', 'N3', 'NE1', 'NE2', 'S1', 'S2', 'S3', 'W1', 'W2'] as const;
export type B2bZone = (typeof B2B_ZONES)[number];

export interface IZone {
  name:             string;   // e.g. "N1", "W1", "Local"
  label:            string;   // human-readable e.g. "North 1 – Delhi NCR"
  states:           string[]; // state names as stored in pincodes collection
  cityOverrides:    string[]; // city/district names that override their state's zone
  pincodeOverrides: string[]; // 6-digit pincodes — highest priority (checked before city/state)
  surcharge:        boolean;  // true = HP/JK/NE surcharge applies for deliveries in this zone
  greenTax?:        boolean;  // true = green tax applies when this zone is origin or destination
}

export interface IRateCard extends Document {
  name: string;
  description?: string;
  isActive: boolean;
  rateCardType: DeliveryType;

  // Dynamic zone definitions — each zone maps states (and optional city overrides) to a zone name.
  // Freight lookup: pincode → state (from pincodes collection) → find zone here → zoneMatrix[from][to]
  zones: IZone[];

  // Zone matrix: base rate ₹/kg for each origin-zone × dest-zone pair
  // Keys are zone names from zones[]. Stored as Mixed so zone names can be anything.
  zoneMatrix: Record<string, Record<string, number>>;

  // COD charge
  codChargeType: 'flat' | 'percent';
  codChargeValue: number;
  codChargeMin?: number;
  codChargeMax?: number;

  // RTO
  rtoPercent: number; // % of forward rate

  // Additional surcharges
  hpJkNeSurcharge?: number;    // ₹/kg for HP, J&K, NE deliveries
  minFreightPerDocket?: number; // flat minimum freight
  docketCharges?: number;       // flat per-docket charge

  fovPercent?: number;          // Freight on Value % (min fovMin)
  fovMin?: number;

  greenTaxPerKg?: number;       // ₹/kg (min greenTaxMin)
  greenTaxMin?: number;

  fuelSurchargePercent?: number; // applied on base freight

  oda1PerKg?: number;           // ODA Level 1 ₹/kg (min oda1Min)
  oda1Min?: number;
  oda2PerKg?: number;           // ODA Level 2 ₹/kg (min oda2Min)
  oda2Min?: number;

  handlingPerKg?: number;       // ₹/kg

  mallDeliveryPerKg?: number;   // ₹/kg (min mallDeliveryMin)
  mallDeliveryMin?: number;

  csdDeliveryPerKg?: number;    // ₹/kg (min csdMin)
  csdMin?: number;

  higherFloorPerKg?: number;    // ₹/kg OR flat — take higher
  higherFloorFlat?: number;

  reAttemptPerKg?: number;      // ₹/kg OR flat — take higher
  reAttemptFlat?: number;

  demurragePerKg?: number;      // ₹/kg (min demurrageMin)
  demurrageMin?: number;

  gstPercent?: number;          // GST applied on subtotal at the end (e.g. 18)

  // Reverse shipment charges
  rvpBaseFee?: number;          // flat ₹ added to forward freight for RVP option (e.g. 75)
  qcChargeFlat?: number;        // flat ₹ per QC-enabled reverse order (e.g. 60)

  isDefault: boolean; // true = seeded platform card, cannot be edited or deleted

  // Associations
  courierId?: mongoose.Types.ObjectId;
  endClientId?: mongoose.Types.ObjectId;

  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const zoneSchema = new Schema<IZone>(
  {
    name:             { type: String, required: true, trim: true },
    label:            { type: String, required: true, trim: true },
    states:           { type: [String], default: [] },
    cityOverrides:    { type: [String], default: [] },
    pincodeOverrides: { type: [String], default: [] },
    surcharge:        { type: Boolean, default: false },
    greenTax:         { type: Boolean, default: false },
  },
  { _id: false },
);

const rateCardSchema = new Schema<IRateCard>(
  {
    name:           { type: String, required: true, trim: true },
    description:    { type: String, default: null },
    isActive:       { type: Boolean, default: true },
    rateCardType:   { type: String, enum: DELIVERY_TYPES, required: true },

    zones:      { type: [zoneSchema], default: [] },
    zoneMatrix: { type: Schema.Types.Mixed, default: {} },

    codChargeType:  { type: String, enum: ['flat', 'percent'], default: 'percent' },
    codChargeValue: { type: Number, default: 0 },
    codChargeMin:   { type: Number, default: null },
    codChargeMax:   { type: Number, default: null },

    rtoPercent: { type: Number, default: 75 },

    hpJkNeSurcharge:   { type: Number, default: null },
    minFreightPerDocket:{ type: Number, default: null },
    docketCharges:      { type: Number, default: null },

    fovPercent: { type: Number, default: null },
    fovMin:     { type: Number, default: null },

    greenTaxPerKg: { type: Number, default: null },
    greenTaxMin:   { type: Number, default: null },

    fuelSurchargePercent: { type: Number, default: null },

    oda1PerKg: { type: Number, default: null },
    oda1Min:   { type: Number, default: null },
    oda2PerKg: { type: Number, default: null },
    oda2Min:   { type: Number, default: null },

    handlingPerKg: { type: Number, default: null },

    mallDeliveryPerKg: { type: Number, default: null },
    mallDeliveryMin:   { type: Number, default: null },

    csdDeliveryPerKg: { type: Number, default: null },
    csdMin:           { type: Number, default: null },

    higherFloorPerKg: { type: Number, default: null },
    higherFloorFlat:  { type: Number, default: null },

    reAttemptPerKg: { type: Number, default: null },
    reAttemptFlat:  { type: Number, default: null },

    demurragePerKg: { type: Number, default: null },
    demurrageMin:   { type: Number, default: null },

    gstPercent: { type: Number, default: null },

    rvpBaseFee:   { type: Number, default: null },
    qcChargeFlat: { type: Number, default: null },

    isDefault:   { type: Boolean, default: false },

    courierId:   { type: Schema.Types.ObjectId, ref: 'Courier', default: null },
    endClientId: { type: Schema.Types.ObjectId, ref: 'User',    default: null },

    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

rateCardSchema.index({ courierId: 1, endClientId: 1, isActive: 1 });
rateCardSchema.index({ isActive: 1, deletedAt: 1 });

// Seed the default B2B zone matrix — 14-zone system mapped from the courier rate card sheet.
// Sheet zones: N1 N2 N3 E(=E1) E2 NE1 NE2 W1 W2 S1 S2 Central(=C1/C2)
// S3 (Andaman/Lakshadweep) is not in the sheet; rates estimated at NE2-level remoteness.
export const DEFAULT_B2B_ZONE_MATRIX: Record<B2bZone, Record<B2bZone, number>> = {
  //           C1    C2    E1    E2    N1    N2    N3    NE1   NE2   S1    S2    S3    W1    W2
  N1:  { C1: 14,   C2: 14,   E1: 13.5, E2: 16,   N1: 6,    N2: 8.5,  N3: 14.5, NE1: 23,   NE2: 36,   S1: 16,   S2: 18,   S3: 36,   W1: 13.5, W2: 18   },
  N2:  { C1: 14.5, C2: 14.5, E1: 15,   E2: 17,   N1: 8.5,  N2: 8.5,  N3: 16,   NE1: 27,   NE2: 46,   S1: 17,   S2: 19.5, S3: 46,   W1: 14.5, W2: 17   },
  N3:  { C1: 17,   C2: 17,   E1: 17,   E2: 20,   N1: 16,   N2: 16,   N3: 11,   NE1: 36,   NE2: 41,   S1: 18,   S2: 19,   S3: 41,   W1: 16,   W2: 17   },
  E1:  { C1: 14.5, C2: 14.5, E1: 8.5,  E2: 11,   N1: 14.5, N2: 14.5, N3: 18,   NE1: 22,   NE2: 30,   S1: 16,   S2: 21,   S3: 30,   W1: 14.5, W2: 16   },
  E2:  { C1: 14.5, C2: 14.5, E1: 11,   E2: 11,   N1: 16,   N2: 16,   N3: 18,   NE1: 23,   NE2: 36,   S1: 16,   S2: 20.5, S3: 36,   W1: 16,   W2: 16   },
  NE1: { C1: 31,   C2: 31,   E1: 13,   E2: 16,   N1: 23,   N2: 25,   N3: 36,   NE1: 11,   NE2: 12,   S1: 16,   S2: 18,   S3: 36,   W1: 16,   W2: 17   },
  NE2: { C1: 36,   C2: 36,   E1: 16,   E2: 17,   N1: 36,   N2: 41,   N3: 41,   NE1: 12,   NE2: 11,   S1: 15,   S2: 17,   S3: 41,   W1: 15,   W2: 16   },
  W1:  { C1: 12,   C2: 12,   E1: 16,   E2: 17,   N1: 11,   N2: 16,   N3: 16,   NE1: 25,   NE2: 36,   S1: 16,   S2: 17,   S3: 36,   W1: 8.5,  W2: 10   },
  W2:  { C1: 13,   C2: 13,   E1: 18,   E2: 18,   N1: 16,   N2: 13,   N3: 17,   NE1: 25,   NE2: 36,   S1: 16,   S2: 17,   S3: 36,   W1: 11,   W2: 7    },
  S1:  { C1: 14,   C2: 14,   E1: 17,   E2: 20,   N1: 13,   N2: 16,   N3: 18,   NE1: 27,   NE2: 31,   S1: 8.5,  S2: 12,   S3: 31,   W1: 14,   W2: 16   },
  S2:  { C1: 16,   C2: 16,   E1: 21,   E2: 21,   N1: 21,   N2: 18,   N3: 21,   NE1: 29,   NE2: 36,   S1: 11,   S2: 11,   S3: 36,   W1: 14,   W2: 14   },
  S3:  { C1: 36,   C2: 36,   E1: 21,   E2: 21,   N1: 36,   N2: 41,   N3: 41,   NE1: 36,   NE2: 41,   S1: 15,   S2: 17,   S3: 11,   W1: 17,   W2: 17   },
  C1:  { C1: 11,   C2: 11,   E1: 16,   E2: 18,   N1: 12,   N2: 13,   N3: 17,   NE1: 25,   NE2: 31,   S1: 17,   S2: 22,   S3: 31,   W1: 11,   W2: 11   },
  C2:  { C1: 11,   C2: 11,   E1: 16,   E2: 18,   N1: 12,   N2: 13,   N3: 17,   NE1: 25,   NE2: 31,   S1: 17,   S2: 22,   S3: 31,   W1: 11,   W2: 11   },
};

export const RateCard = mongoose.model<IRateCard>('RateCard', rateCardSchema);
