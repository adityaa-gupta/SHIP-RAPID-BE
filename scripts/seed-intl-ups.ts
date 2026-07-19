import 'dotenv/config';
import mongoose from 'mongoose';
import * as XLSX from 'xlsx';
import path from 'path';
import { InternationalRateCard } from '../src/models/internationalRateCardModel';
import { slabKey } from '../src/lib/internationalFreightCalculator';
import { UPS_FUEL_PERCENT, DEFAULT_GST_PERCENT, UPS_US_INBOUND_FEE } from '../src/constants/internationalRates';
import type { IIntlWeightSlab, IIntlZone, IntlRateMatrix } from '../src/models/internationalRateCardModel';

// UPS — 7 country-group zones (BASIC block), 0.5 kg slabs, fuel 39%, US inbound ₹218/shipment.
const XLSX_PATH = path.resolve(__dirname, '../../UPS RATES WEF 06-07-2026.xlsx');
const NAME = 'UPS International (WEF 06 Jul 2026)';
const EFFECTIVE_FROM = new Date('2026-07-06');
const N_ZONES = 7; // columns 1..7 of the BASIC block

// Normalize a country token from a zone header to a canonical name users type.
const TOKEN_FIX: Record<string, string> = {
  USA: 'United States',
  UK: 'United Kingdom',
  NETHERLAND: 'Netherlands',
};
const titleCase = (s: string) => s.trim().toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
const fixToken = (t: string) => TOKEN_FIX[t.trim().toUpperCase()] ?? titleCase(t);

function parse() {
  const wb = XLSX.readFile(XLSX_PATH);
  const rateSheet = wb.Sheets['Sheet1'];
  const rows = XLSX.utils.sheet_to_json<(string | number)[]>(rateSheet, { header: 1, defval: '' });

  // Header row = the one whose first cell is 'WT'
  const headerIdx = rows.findIndex(r => String(r[0]).trim().toUpperCase() === 'WT');
  const headers = rows[headerIdx];

  // Build zones from columns 1..N_ZONES
  const zones: IIntlZone[] = [];
  for (let col = 1; col <= N_ZONES; col++) {
    const raw = String(headers[col] ?? '').trim();
    if (!raw) continue;
    const isZone7 = raw.toUpperCase().includes('ZONE 7');
    zones.push({
      code: raw,
      label: raw,
      countries: isZone7 ? [] : raw.split('-').map(fixToken),
      isFallback: isZone7,
    });
  }

  // Zone-7 country list from the 'ZONE LIST' sheet (all non-empty cells, minus the header)
  const zoneListSheet = wb.Sheets['ZONE LIST'];
  if (zoneListSheet) {
    const zlRows = XLSX.utils.sheet_to_json<(string | number)[]>(zoneListSheet, { header: 1, defval: '' });
    const countries: string[] = [];
    for (const r of zlRows) {
      for (const cell of r) {
        const c = String(cell ?? '').trim();
        if (c && !c.toUpperCase().includes('ZONE 7')) countries.push(titleCase(c));
      }
    }
    const z7 = zones.find(z => z.isFallback);
    if (z7) z7.countries = [...new Set(countries)];
  }

  // Data rows + weight slabs + rate matrix
  const rateMatrix: IntlRateMatrix = { STANDARD: {} };
  for (const z of zones) rateMatrix.STANDARD[z.code] = {};
  const wts: number[] = [];

  for (const r of rows.slice(headerIdx + 1)) {
    const wt = Number(r[0]);
    if (!isFinite(wt) || wt <= 0) continue;
    wts.push(wt);
    zones.forEach((z, i) => {
      const raw = r[i + 1];
      if (raw === '' || raw == null) return;        // blank cell → not a rate, skip
      const rate = Number(raw);
      if (isFinite(rate) && rate > 0) rateMatrix.STANDARD[z.code][slabKey(wt)] = Math.round(rate * 100) / 100;
    });
  }

  const sortedWts = [...new Set(wts)].sort((a, b) => a - b);
  const weightSlabs: IIntlWeightSlab[] = sortedWts.map((wt, i) => ({
    weightFromKg: i === 0 ? 0 : sortedWts[i - 1],
    weightToKg:   wt,
    billingType:  'fixed',
  }));

  return {
    name: NAME,
    partner: 'UPS' as const,
    currency: 'INR',
    isActive: true,
    isDefault: true,
    effectiveFrom: EFFECTIVE_FROM,
    effectiveTo: null,
    volumetricDivisor: 5000,
    allInclusive: false,
    fuelSurchargePercent: UPS_FUEL_PERCENT,
    gstPercent: DEFAULT_GST_PERCENT,
    products: ['STANDARD'],
    weightSlabs,
    rateMatrix,
    zones,
    usInboundFee: { enabled: true, basis: 'per_shipment' as const, value: UPS_US_INBOUND_FEE, min: null },
  };
}

async function run() {
  const card = parse();
  console.log(`Parsed UPS card: ${card.zones.length} zones, ${card.weightSlabs.length} slabs`);
  console.log('Zones:', card.zones.map(z => `${z.code}(${z.countries.length})`).join(' | '));

  if (process.env.DRY_RUN === '1') {
    console.log('Sample: USA 0.5kg basic =', card.rateMatrix.STANDARD['USA']?.['0.5']);
    return;
  }

  await mongoose.connect(process.env.MONGO_URI!);
  console.log('Connected to MongoDB');
  await InternationalRateCard.updateMany(
    { partner: 'UPS', isActive: true, deletedAt: null },
    { $set: { isActive: false } },
  );
  await InternationalRateCard.findOneAndUpdate(
    { partner: 'UPS', effectiveFrom: EFFECTIVE_FROM },
    { $set: card },
    { upsert: true, new: true },
  );
  console.log('Upserted UPS rate card.');
  await mongoose.disconnect();
}

run().catch(err => { console.error(err); process.exit(1); });
