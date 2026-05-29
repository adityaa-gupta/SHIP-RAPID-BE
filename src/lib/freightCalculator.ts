import { IRateCard, IZone } from '../models/rateCardModel';
import { getZoneForPincode } from './pincodeZone';

export interface FreightInput {
  pickupPincode:   string;
  deliveryPincode: string;
  weightGrams:     number;
  lengthCm?:       number;
  widthCm?:        number;
  heightCm?:       number;
  orderAmount?:    number;
  paymentMode?:    'cod' | 'prepaid';
  codAmount?:      number;
  // B2C only — city/state of delivery address to resolve A–E zone
  deliveryCity?:   string;
  deliveryState?:  string;
}

export interface FreightBreakdown {
  originZone:          string; // B2B: e.g. W1 | B2C: '-'
  destZone:            string; // B2B: e.g. S1 | B2C: e.g. A, B, C
  deadWeightKg:        number;
  volWeightKg:         number;
  chargeableWeightKg:  number;
  baseRate:            number; // B2B: ₹/kg | B2C: 0 (slab-based, not per-kg)
  baseFreight:         number;
  fuelSurcharge:       number; // applied on base freight only
  hpJkNeSurcharge:     number;
  minFreightApplied:   boolean;
  docketCharges:       number;
  fov:                 number;
  greenTax:            number;
  codCharge:           number;
  subtotalBeforeGst:   number;
  gst:                 number;
  total:               number; // final amount including GST
}

// ── B2C helpers ──────────────────────────────────────────────────────────────

function getB2CZone(city: string, state: string, zones: IZone[]): string {
  for (const zone of zones) {
    if (zone.cityOverrides?.some(c => c.toLowerCase() === city.toLowerCase())) return zone.name;
    if (zone.states?.some(s => s.toLowerCase() === state.toLowerCase())) return zone.name;
  }
  return 'D'; // fallback: Rest of India
}

function calcB2CSlab(weightGrams: number, slabs: Record<string, number>): number {
  const weightKg = weightGrams / 1000;

  if (weightGrams <= 500) {
    return slabs.base_0_500 ?? 0;
  }
  if (weightGrams <= 2000) {
    const extraSlabs = Math.ceil((weightGrams - 500) / 500);
    return (slabs.base_0_500 ?? 0) + extraSlabs * (slabs.per_500g ?? 0);
  }
  if (weightKg < 5) {
    const extraKg = Math.ceil(weightKg - 2);
    return (slabs.base_2kg ?? 0) + extraKg * (slabs.per_kg_2to5 ?? 0);
  }
  if (weightKg < 10) {
    const extraKg = Math.ceil(weightKg - 5);
    return (slabs.base_5kg ?? 0) + extraKg * (slabs.per_kg_5to10 ?? 0);
  }
  // >= 10kg: extraKg=0 at exactly 10kg → returns base_10kg directly
  const extraKg = Math.ceil(weightKg - 10);
  return (slabs.base_10kg ?? 0) + extraKg * (slabs.per_kg_10plus ?? 0);
}

// ── Main calculator ──────────────────────────────────────────────────────────

export function calculateFreight(input: FreightInput, rateCard: IRateCard): FreightBreakdown {
  const {
    pickupPincode, deliveryPincode, weightGrams,
    lengthCm, widthCm, heightCm,
    orderAmount, paymentMode, codAmount,
    deliveryCity, deliveryState,
  } = input;

  // ── Weights (same for both B2B and B2C) ──
  const deadWeightKg       = weightGrams / 1000;
  const volWeightKg        = (lengthCm && widthCm && heightCm) ? (lengthCm * widthCm * heightCm) / 5000 : 0;
  const chargeableWeightKg = Math.max(deadWeightKg, volWeightKg);

  const isB2C = rateCard.rateCardType === 'b2c';

  let originZone: string;
  let destZone:   string;
  let baseRate    = 0;
  let baseFreight = 0;
  let hpJkNeSurcharge = 0;

  if (isB2C) {
    // B2C: destination zone only (A–E) + weight slab pricing
    originZone = '-';
    destZone   = getB2CZone(deliveryCity ?? '', deliveryState ?? '', rateCard.zones ?? []);

    const zoneMatrix = (rateCard.zoneMatrix ?? {}) as Record<string, Record<string, number>>;
    const slabs      = zoneMatrix[destZone];
    baseFreight      = slabs ? calcB2CSlab(weightGrams, slabs) : 0;
    // hpJkNeSurcharge not applicable for B2C
  } else {
    // B2B: origin × destination zone matrix, per-kg rate
    const origin = getZoneForPincode(pickupPincode);
    const dest   = getZoneForPincode(deliveryPincode);
    originZone = origin.zone;
    destZone   = dest.zone;

    const zoneMatrix = (rateCard.zoneMatrix ?? {}) as Record<string, Record<string, number>>;
    baseRate    = zoneMatrix[originZone]?.[destZone] ?? 0;
    baseFreight = chargeableWeightKg * baseRate;

    const hpJkNeSurchargePerKg = rateCard.hpJkNeSurcharge ?? 0;
    hpJkNeSurcharge = (origin.surcharge || dest.surcharge)
      ? chargeableWeightKg * hpJkNeSurchargePerKg
      : 0;
  }

  // ── Fuel Surcharge (applied on base freight only, per rate card formula) ──
  let fuelSurcharge = 0;
  if (rateCard.fuelSurchargePercent) {
    fuelSurcharge = baseFreight * (rateCard.fuelSurchargePercent / 100);
  }

  let subtotal = baseFreight + hpJkNeSurcharge + fuelSurcharge;

  // ── Min freight ──
  const minFreight        = rateCard.minFreightPerDocket ?? 0;
  const minFreightApplied = subtotal < minFreight;
  if (minFreightApplied) subtotal = minFreight;

  // ── Docket charges ──
  const docketCharges = rateCard.docketCharges ?? 0;
  subtotal += docketCharges;

  // ── FOV ──
  let fov = 0;
  if (rateCard.fovPercent && orderAmount) {
    fov = Math.max((orderAmount * rateCard.fovPercent) / 100, rateCard.fovMin ?? 0);
    subtotal += fov;
  }

  // ── Green Tax ──
  let greenTax = 0;
  if (rateCard.greenTaxPerKg) {
    greenTax = Math.max(chargeableWeightKg * rateCard.greenTaxPerKg, rateCard.greenTaxMin ?? 0);
    subtotal += greenTax;
  }

  // ── COD charge ──
  let codCharge = 0;
  if (paymentMode === 'cod' && codAmount && codAmount > 0) {
    if (rateCard.codChargeType === 'percent') {
      codCharge = Math.max(
        (codAmount * rateCard.codChargeValue) / 100,
        rateCard.codChargeMin ?? 0,
      );
      if (rateCard.codChargeMax) codCharge = Math.min(codCharge, rateCard.codChargeMax);
    } else {
      codCharge = rateCard.codChargeValue;
    }
  }
  subtotal += codCharge;

  // ── GST (applied on full subtotal at the end) ──
  const subtotalBeforeGst = subtotal;
  const gst = rateCard.gstPercent ? +(subtotalBeforeGst * (rateCard.gstPercent / 100)).toFixed(2) : 0;
  const total = Math.round(subtotalBeforeGst + gst);

  return {
    originZone,
    destZone,
    deadWeightKg:       +deadWeightKg.toFixed(3),
    volWeightKg:        +volWeightKg.toFixed(3),
    chargeableWeightKg: +chargeableWeightKg.toFixed(3),
    baseRate,
    baseFreight:        +baseFreight.toFixed(2),
    fuelSurcharge:      +fuelSurcharge.toFixed(2),
    hpJkNeSurcharge:    +hpJkNeSurcharge.toFixed(2),
    minFreightApplied,
    docketCharges:      +docketCharges.toFixed(2),
    fov:                +fov.toFixed(2),
    greenTax:           +greenTax.toFixed(2),
    codCharge:          +codCharge.toFixed(2),
    subtotalBeforeGst:  +subtotalBeforeGst.toFixed(2),
    gst,
    total,
  };
}
