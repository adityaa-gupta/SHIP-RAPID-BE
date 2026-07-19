/* No-DB sanity check for the international freight calculator (features §11). Run: npx tsx scripts/sanity-intl-calc.ts */
import { calculateInternationalFreight } from '../src/lib/internationalFreightCalculator';
import type { IInternationalRateCard } from '../src/models/internationalRateCardModel';

const noOda = () => 0;
let failures = 0;
const approx = (a: number, b: number, tol = 1) => Math.abs(a - b) <= tol;
const check = (label: string, got: number, want: number) => {
  const ok = approx(got, want);
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}  got=${got}  want≈${want}`);
};

// ── UPS USA 0.5 kg, prepaid ────────────────────────────────────────────────
// base 1028.53 → FSC 39% → +US inbound 218 → GST 18% (last)
const upsCard = {
  partner: 'UPS', currency: 'INR', allInclusive: false,
  fuelSurchargePercent: 39, gstPercent: 18, volumetricDivisor: 5000,
  products: ['STANDARD'],
  zones: [{ code: 'USA', label: 'USA', countries: ['United States'], isFallback: false }],
  weightSlabs: [{ weightFromKg: 0, weightToKg: 0.5, billingType: 'fixed' }],
  rateMatrix: { STANDARD: { USA: { '0.5': 1028.53 } } },
  usInboundFee: { enabled: true, basis: 'per_shipment', value: 218, min: null },
  pss: null, goGreen: null, commercialClearance: null, csbVCharge: null,
  oddDimension: null, addressCorrection: null,
} as unknown as IInternationalRateCard;

const ups = calculateInternationalFreight(
  { destinationCountry: 'United States', weightGrams: 500 }, upsCard, noOda,
);
if (ups.ok) {
  const b = ups.breakdown;
  const expectedSub = 1028.53 + 1028.53 * 0.39 + 218;      // base + fsc + usInbound
  const expectedTotal = Math.round(expectedSub * 1.18);
  check('UPS baseFreight', b.baseFreight, 1028.53);
  check('UPS fuelSurcharge', b.fuelSurcharge, 401.13);
  check('UPS usInbound', b.usInbound, 218);
  check('UPS total (GST last)', b.total, expectedTotal);
} else { failures++; console.log('FAIL  UPS did not price:', ups.reason); }

// ── GPX UK Non Doc 0.5 kg (all-inclusive → no FSC/GST) ──────────────────────
const gpxCard = {
  partner: 'GPX', currency: 'INR', allInclusive: true,
  fuelSurchargePercent: null, gstPercent: null, volumetricDivisor: 5000,
  products: ['Non Doc'],
  zones: [{ code: 'UK', label: 'UK', countries: ['United Kingdom'], isFallback: true }],
  weightSlabs: [{ weightFromKg: 0, weightToKg: 0.5, billingType: 'fixed' }],
  rateMatrix: { 'Non Doc': { UK: { '0.5': 585.79 } } },
  pss: null, goGreen: null, commercialClearance: null, csbVCharge: null,
  oddDimension: null, usInboundFee: null, addressCorrection: null,
} as unknown as IInternationalRateCard;

const gpx = calculateInternationalFreight(
  { destinationCountry: 'United Kingdom', weightGrams: 500, product: 'Non Doc' }, gpxCard, noOda,
);
if (gpx.ok) {
  check('GPX total (all-inclusive)', gpx.breakdown.total, 586);
  check('GPX fuelSurcharge is 0', gpx.breakdown.fuelSurcharge, 0);
  check('GPX gst is 0', gpx.breakdown.gst, 0);
} else { failures++; console.log('FAIL  GPX did not price:', gpx.reason); }

// ── Fallback zone: unmapped country → GPX UK fallback ───────────────────────
const fb = calculateInternationalFreight(
  { destinationCountry: 'Narnia', weightGrams: 500, product: 'Non Doc' }, gpxCard, noOda,
);
check('Fallback zone prices unmapped country', fb.ok ? 1 : 0, 1);

// ── No fallback: FedEx-style unmapped country → unpriced ─────────────────────
const noFbCard = { ...gpxCard, zones: [{ code: 'UK', label: 'UK', countries: ['United Kingdom'], isFallback: false }] } as unknown as IInternationalRateCard;
const noFb = calculateInternationalFreight(
  { destinationCountry: 'Narnia', weightGrams: 500, product: 'Non Doc' }, noFbCard, noOda,
);
check('No-fallback unmapped country is unpriced', noFb.ok ? 0 : 1, 1);

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
