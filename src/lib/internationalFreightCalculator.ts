import {
  IInternationalRateCard,
  ISurchargeRule,
} from '../models/internationalRateCardModel';
import { resolveIntlZone } from './intlZoneResolver';
import { IntlShipmentType } from '../constants/internationalRates';

export interface IntlFreightInput {
  destinationCountry: string;
  destinationPostcode?: string | null;
  product?: string | null;              // omit → the card's first product
  weightGrams: number;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  isCommercial?: boolean;
  shipmentType?: IntlShipmentType | null;
  hasOddDimension?: boolean;
  addressCorrectionRequired?: boolean;
}

export interface IntlFreightBreakdown {
  partner:            string;
  product:            string;
  zone:               string;
  deadWeightKg:       number;
  volWeightKg:        number;
  chargeableKg:       number;
  slab:               string;   // human label e.g. "0–0.5 kg"
  baseRate:           number;   // fixed amount OR ₹/kg from the matrix
  baseFreight:        number;
  fuelSurcharge:      number;
  pss:                number;
  goGreen:            number;
  commercialClearance: number;
  csbV:               number;
  oddDimension:       number;
  oda:                number;
  usInbound:          number;
  addressCorrection:  number;
  subtotalBeforeGst:  number;
  gst:                number;
  total:              number;
  currency:           string;
}

export type IntlQuoteResult =
  | { ok: true; breakdown: IntlFreightBreakdown }
  | { ok: false; reason: string };

// Function that returns the ODA charge for a postcode (0 when not listed).
export type OdaLookup = (postalCode: string | null | undefined) => number;

const USA_NAMES = new Set(['usa', 'us', 'united states', 'united states of america']);

const round2 = (n: number): number => Math.round(n * 100) / 100;

// Slab lookup key — must match how importers key the rate matrix.
export const slabKey = (weightToKg: number): string => String(Number(weightToKg));

const applyRule = (rule: ISurchargeRule | null | undefined, chargeableKg: number): number => {
  if (!rule || !rule.enabled) return 0;
  let amount = rule.basis === 'per_kg' ? rule.value * chargeableKg : rule.value;
  if (rule.min != null) amount = Math.max(amount, rule.min);
  return amount;
};

/**
 * The 14-step international freight calculator (see features/13-international-rate-cards.md §4).
 * Pure function. `odaLookup` is injected so it stays free of DB access.
 * Returns a discriminated result so callers can list cards that couldn't price the shipment.
 */
export function calculateInternationalFreight(
  input: IntlFreightInput,
  card: IInternationalRateCard,
  odaLookup: OdaLookup,
): IntlQuoteResult {
  // 1. Zone
  const zone = resolveIntlZone(input.destinationCountry, card.zones);
  if (!zone) return { ok: false, reason: 'destination country not mapped to any zone' };

  // Product selection
  const product = input.product ?? card.products[0];
  if (!product || !card.products.includes(product)) {
    return { ok: false, reason: `product '${product ?? '(none)'}' not offered by this card` };
  }

  // 2. Chargeable weight
  const deadWeightKg = input.weightGrams / 1000;
  const hasDims = !!(input.lengthCm && input.widthCm && input.heightCm);
  const volWeightKg = hasDims
    ? (input.lengthCm! * input.widthCm! * input.heightCm!) / (card.volumetricDivisor || 5000)
    : 0;
  const chargeableKg = Math.max(deadWeightKg, volWeightKg);

  // 3. Slab
  const slab = card.weightSlabs.find(
    s => chargeableKg > s.weightFromKg && chargeableKg <= s.weightToKg,
  );
  if (!slab) return { ok: false, reason: 'weight exceeds the highest configured slab' };

  // 4. Base freight
  const rate = card.rateMatrix?.[product]?.[zone.code]?.[slabKey(slab.weightToKg)];
  if (rate == null || rate <= 0) {
    return { ok: false, reason: `no rate for ${product} / ${zone.code} / ${slab.weightToKg}kg` };
  }
  const baseFreight = slab.billingType === 'per_kg' ? rate * chargeableKg : rate;

  // 5. Fuel surcharge (base freight only; skipped for all-inclusive cards)
  const fuelSurcharge =
    card.allInclusive || !card.fuelSurchargePercent
      ? 0
      : baseFreight * (card.fuelSurchargePercent / 100);

  // 6–13. Conditional surcharges
  const pss = applyRule(card.pss, chargeableKg);
  const goGreen = card.partner === 'DHL' ? applyRule(card.goGreen, chargeableKg) : 0;
  const commercialClearance = input.isCommercial ? applyRule(card.commercialClearance, chargeableKg) : 0;
  const csbV = input.shipmentType === 'CSB-V' ? applyRule(card.csbVCharge, chargeableKg) : 0;
  const oddDimension = input.hasOddDimension ? applyRule(card.oddDimension, chargeableKg) : 0;
  const oda = Math.max(0, odaLookup(input.destinationPostcode) || 0);
  const isUsa = USA_NAMES.has(input.destinationCountry.trim().toLowerCase());
  const usInbound = isUsa ? applyRule(card.usInboundFee, chargeableKg) : 0;
  const addressCorrection = input.addressCorrectionRequired ? applyRule(card.addressCorrection, chargeableKg) : 0;

  // 14. Total (GST last; skipped for all-inclusive cards)
  const subtotalBeforeGst =
    baseFreight + fuelSurcharge + pss + goGreen + commercialClearance +
    csbV + oddDimension + oda + usInbound + addressCorrection;
  const gst = card.allInclusive || !card.gstPercent ? 0 : subtotalBeforeGst * (card.gstPercent / 100);
  const total = Math.round(subtotalBeforeGst + gst);

  return {
    ok: true,
    breakdown: {
      partner:            card.partner,
      product,
      zone:               zone.code,
      deadWeightKg:       round2(deadWeightKg),
      volWeightKg:        round2(volWeightKg),
      chargeableKg:       round2(chargeableKg),
      slab:               `${slab.weightFromKg}–${slab.weightToKg} kg`,
      baseRate:           round2(rate),
      baseFreight:        round2(baseFreight),
      fuelSurcharge:      round2(fuelSurcharge),
      pss:                round2(pss),
      goGreen:            round2(goGreen),
      commercialClearance: round2(commercialClearance),
      csbV:               round2(csbV),
      oddDimension:       round2(oddDimension),
      oda:                round2(oda),
      usInbound:          round2(usInbound),
      addressCorrection:  round2(addressCorrection),
      subtotalBeforeGst:  round2(subtotalBeforeGst),
      gst:                round2(gst),
      total,
      currency:           card.currency,
    },
  };
}
