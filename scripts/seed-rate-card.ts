import 'dotenv/config';
import mongoose from 'mongoose';
import { RateCard, DEFAULT_B2B_ZONE_MATRIX } from '../src/models/rateCardModel';
import type { IZone } from '../src/models/rateCardModel';

// Charges from B2B Rate Card sheet
const B2B_CHARGES = {
  fuelSurchargePercent: 14,     // 14% on base freight only
  docketCharges:        100,
  fovPercent:           0.1,
  fovMin:               100,
  greenTaxPerKg:        0.5,
  greenTaxMin:          100,
  minFreightPerDocket:  500,
  hpJkNeSurcharge:      3.5,    // ₹3.5/kg for HP, J&K, NE zones
  oda1PerKg:            3,
  oda1Min:              800,
  demurragePerKg:       1.2,
  demurrageMin:         110,
  gstPercent:           18,     // GST on full subtotal
};

// Default B2B zone definitions (14-zone system matching DEFAULT_B2B_ZONE_MATRIX)
// State names must match exactly what's in the pincodes collection (title-cased)
const DEFAULT_B2B_ZONES: IZone[] = [
  {
    name:          'C1',
    label:         'Central 1 – MP',
    states:        ['Madhya Pradesh'],
    cityOverrides: [],
    surcharge:     false,
  },
  {
    name:          'C2',
    label:         'Central 2 – Chhattisgarh',
    states:        ['Chhattisgarh'],
    cityOverrides: [],
    surcharge:     false,
  },
  {
    name:          'E1',
    label:         'East 1 – Bengal & Bihar',
    states:        ['West Bengal', 'Bihar'],
    cityOverrides: [],
    surcharge:     false,
  },
  {
    name:          'E2',
    label:         'East 2 – Odisha & Jharkhand',
    states:        ['Odisha', 'Jharkhand'],
    cityOverrides: [],
    surcharge:     false,
  },
  {
    name:          'N1',
    label:         'North 1 – Delhi NCR',
    states:        ['Delhi'],
    cityOverrides: ['Noida', 'Gurgaon', 'Faridabad', 'Ghaziabad', 'New Delhi'],
    surcharge:     false,
    greenTax:      true,
  },
  {
    name:          'N2',
    label:         'North 2 – Northern Plains',
    states:        ['Haryana', 'Punjab', 'Rajasthan', 'Uttar Pradesh'],
    cityOverrides: [],
    surcharge:     false,
  },
  {
    name:          'N3',
    label:         'North 3 – Hill States',
    states:        ['Himachal Pradesh', 'Jammu And Kashmir', 'Uttarakhand'],
    cityOverrides: [],
    surcharge:     true,
  },
  {
    name:          'NE1',
    label:         'North East 1 – Guwahati & Assam',
    states:        ['Assam', 'Meghalaya'],
    cityOverrides: [],
    surcharge:     false,
  },
  {
    name:          'NE2',
    label:         'North East 2 – Deep NE',
    states:        ['Arunachal Pradesh', 'Manipur', 'Mizoram', 'Nagaland', 'Sikkim', 'Tripura'],
    cityOverrides: [],
    surcharge:     true,
  },
  {
    name:          'S1',
    label:         'South 1 – Metro Hubs',
    states:        [],
    cityOverrides: ['Bangalore', 'Bengaluru', 'Hyderabad', 'Chennai', 'Kochi', 'Coimbatore'],
    surcharge:     false,
  },
  {
    name:          'S2',
    label:         'South 2 – South States',
    states:        ['Andhra Pradesh', 'Telangana', 'Karnataka', 'Tamil Nadu', 'Puducherry', 'Kerala'],
    cityOverrides: [],
    surcharge:     false,
  },
  {
    name:          'S3',
    label:         'South 3 – Andaman & Island Territories',
    states:        ['Andaman And Nicobar Islands', 'Lakshadweep'],
    cityOverrides: [],
    surcharge:     true,
  },
  {
    name:          'W1',
    label:         'West 1 – Gujarat & Mumbai Hub',
    states:        ['Gujarat'],
    cityOverrides: ['Mumbai', 'Bhiwandi', 'Pune', 'Navi Mumbai', 'Thane'],
    surcharge:     false,
  },
  {
    name:          'W2',
    label:         'West 2 – Maharashtra & Goa',
    states:        ['Maharashtra', 'Goa'],
    cityOverrides: [],
    surcharge:     false,
  },
];

// B2C surface rate card — 5-zone weight slab structure (Sheet 6)
// Stored as zoneMatrix for UI compatibility; freight calculator interprets it as slabs
const B2C_ZONE_MATRIX = {
  // Each zone stores: { base_0_500, per_500g, base_2kg, per_kg_2to5, base_5kg, per_kg_5to10, base_10kg, per_kg_10plus }
  A: { base_0_500: 22, per_500g: 23, base_2kg: 95,  per_kg_2to5: 15, base_5kg: 100, per_kg_5to10: 20, base_10kg: 200, per_kg_10plus: 20 },
  B: { base_0_500: 33, per_500g: 20, base_2kg: 92,  per_kg_2to5: 15, base_5kg: 115, per_kg_5to10: 24, base_10kg: 230, per_kg_10plus: 24 },
  C: { base_0_500: 39, per_500g: 22, base_2kg: 102, per_kg_2to5: 15, base_5kg: 132, per_kg_5to10: 27, base_10kg: 262, per_kg_10plus: 27 },
  D: { base_0_500: 43, per_500g: 29, base_2kg: 127, per_kg_2to5: 15, base_5kg: 147, per_kg_5to10: 30, base_10kg: 292, per_kg_10plus: 30 },
  E: { base_0_500: 53, per_500g: 32, base_2kg: 144, per_kg_2to5: 15, base_5kg: 154, per_kg_5to10: 32, base_10kg: 307, per_kg_10plus: 32 },
};

// B2C zone definitions — state-based defaults for a hub-agnostic model.
// A = Local metro hubs (city overrides), B = Regional/North-Central, C = South/West metros,
// D = Rest of India. Admin can tune per their actual dispatch hub.
const DEFAULT_B2C_ZONES: IZone[] = [
  {
    name:          'A',
    label:         'Zone A – Local / Metro Hubs',
    states:        ['Delhi', 'Chandigarh'],
    cityOverrides: ['Noida', 'Gurgaon', 'Gurugram', 'Faridabad', 'Ghaziabad', 'New Delhi'],
    surcharge:     false,
  },
  {
    name:          'B',
    label:         'Zone B – Regional',
    states:        ['Haryana', 'Punjab', 'Uttar Pradesh', 'Rajasthan', 'Uttarakhand', 'Madhya Pradesh', 'Bihar'],
    cityOverrides: [],
    surcharge:     false,
  },
  {
    name:          'C',
    label:         'Zone C – Metro to Metro',
    states:        ['Maharashtra', 'Gujarat', 'Karnataka', 'Tamil Nadu', 'West Bengal', 'Andhra Pradesh', 'Telangana', 'Hyderabad', 'The Dadra And Nagar Haveli And Daman And Diu'],
    cityOverrides: [],
    surcharge:     false,
  },
  {
    name:          'D',
    label:         'Zone D – Rest of India',
    states:        ['Odisha', 'Jharkhand', 'Chhattisgarh', 'Kerala', 'Goa', 'Puducherry', 'Ladakh', 'Lakshadweep', 'Andaman And Nicobar Islands'],
    cityOverrides: [],
    surcharge:     false,
  },
  {
    name:          'E',
    label:         'Zone E – Special Zone',
    states:        ['Himachal Pradesh', 'Jammu And Kashmir', 'Arunachal Pradesh', 'Assam', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Sikkim', 'Tripura'],
    cityOverrides: [],
    surcharge:     true,
  },
];

async function seedB2B() {
  const existing = await RateCard.findOne({ name: 'Default B2B Rate Card', deletedAt: null });
  if (existing) {
    await RateCard.updateOne({ _id: existing._id }, {
      $set: {
        rateCardType:   'b2b',
        description:    'Standard B2B 14-zone rate card.',
        isDefault:      true,
        zones:          DEFAULT_B2B_ZONES,
        zoneMatrix:     DEFAULT_B2B_ZONE_MATRIX,
        codChargeType:  'flat',
        codChargeValue: 400,
        codChargeMin:   null,
        rtoPercent:     75,
        ...B2B_CHARGES,
        // clear stale fields from previous seeds
        $unset: undefined,
      },
    });
    // Unset any stale fields not in the current seed
    await RateCard.updateOne({ _id: existing._id }, {
      $unset: { handlingPerKg: '', mallDeliveryPerKg: '', mallDeliveryMin: '', oda2PerKg: '', oda2Min: '' },
    });
    console.log('Default B2B Rate Card updated with zone definitions.');
    return;
  }

  await RateCard.create({
    name:         'Default B2B Rate Card',
    description:  'Standard B2B 14-zone rate card.',
    isActive:     true,
    isDefault:    true,
    rateCardType: 'b2b',
    zones:        DEFAULT_B2B_ZONES,
    zoneMatrix:   DEFAULT_B2B_ZONE_MATRIX,
    codChargeType:  'flat',
    codChargeValue: 400,
    codChargeMin:   null,
    rtoPercent:     75,
    ...B2B_CHARGES,
    courierId:   null,
    endClientId: null,
  });
  console.log('Default B2B Rate Card created.');
}

async function seedB2C() {
  const existing = await RateCard.findOne({ name: 'Default B2C Rate Card', deletedAt: null });
  if (existing) {
    await RateCard.updateOne({ _id: existing._id }, {
      $set: {
        rateCardType: 'b2c',
        isDefault:    true,
        zones:        DEFAULT_B2C_ZONES,
        zoneMatrix:   B2C_ZONE_MATRIX,
        gstPercent:   18,
        rvpBaseFee:   75,
        qcChargeFlat: 60,
      },
    });
    console.log('Default B2C Rate Card updated with zone definitions.');
    return;
  }

  await RateCard.create({
    name:         'Default B2C Rate Card',
    description:  'Standard B2C surface rate card with 5-zone weight slab pricing (A=Local, B=Regional, C=Metro-Metro, D=Rest of India, E=Special Zone).',
    isActive:     true,
    isDefault:    true,
    rateCardType: 'b2c',
    zones:        DEFAULT_B2C_ZONES,
    zoneMatrix:   B2C_ZONE_MATRIX,
    codChargeType:  'percent',
    codChargeValue: 1.5,
    codChargeMin:   25,
    rtoPercent:     150, // 1.5× forward rate per doc
    gstPercent:     18,
    rvpBaseFee:     75,  // RVP = max(forward + ₹75, forward × 1.5)
    qcChargeFlat:   60,  // ₹60 flat per QC-enabled reverse order
    courierId:   null,
    endClientId: null,
  });
  console.log('Default B2C Rate Card created.');
}

async function seed() {
  await mongoose.connect(process.env.MONGO_URI!);
  console.log('Connected to MongoDB');
  await seedB2B();
  await seedB2C();
  await mongoose.disconnect();
  console.log('Done.');
}

seed().catch((err) => { console.error(err); process.exit(1); });
