import 'dotenv/config';
import mongoose from 'mongoose';
import * as XLSX from 'xlsx';
import path from 'path';
import { InternationalRateCard } from '../src/models/internationalRateCardModel';
import { slabKey } from '../src/lib/internationalFreightCalculator';
import { FEDEX_FUEL_PERCENT, DEFAULT_GST_PERCENT } from '../src/constants/internationalRates';
import type { IIntlWeightSlab, IIntlZone, IntlRateMatrix } from '../src/models/internationalRateCardModel';

// FedEx — zones A–N, products Envelope/Pak/Package, 0.5 kg slabs, fuel 38.25%.
const XLSX_PATH = path.resolve(__dirname, '../../fedex  rates 06-07-2026.xlsx');
const NAME = 'FedEx International Priority (WEF 06 Jul 2026)';
const EFFECTIVE_FROM = new Date('2026-07-06');

const titleCase = (s: string) => s.trim().toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

function parse() {
  const wb = XLSX.readFile(XLSX_PATH);
  const rows = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets['RATES'], { header: 1, defval: '' });

  const rateMatrix: IntlRateMatrix = { Envelope: {}, Pak: {}, Package: {} };
  const wts = new Set<number>();
  let zoneLetters: string[] = [];
  let currentProduct: 'Envelope' | 'Pak' | 'Package' | null = null;

  const ensureZone = (product: string, letter: string) => {
    if (!rateMatrix[product]) rateMatrix[product] = {};
    if (!rateMatrix[product][letter]) rateMatrix[product][letter] = {};
  };

  for (const r of rows) {
    const c0 = String(r[0] ?? '').trim();
    const c1 = String(r[1] ?? '').trim();

    // Zone header row → capture the A..N letters and their column positions.
    // The sheet repeats the zone columns for a BASIC+FUEL block to the right;
    // keep only the FIRST occurrence of each letter (the BASIC block).
    if (c1.toLowerCase().startsWith('zone ')) {
      zoneLetters = [];
      const seen = new Set<string>();
      for (let col = 1; col < r.length; col++) {
        const m = String(r[col] ?? '').trim().match(/^zone\s+([a-z])$/i);
        if (!m) continue;
        const letter = m[1].toUpperCase();
        if (seen.has(letter)) continue; // skip the fuel/GST duplicate block
        seen.add(letter);
        zoneLetters[col] = letter;
      }
      continue;
    }

    // Product section markers
    if (/^fedex pak$/i.test(c1)) { currentProduct = 'Pak'; continue; }
    if (/^package$/i.test(c1))   { currentProduct = 'Package'; continue; }

    // Envelope is a single flat row (no weight column) → model as a 0.5 kg fixed slab.
    // Sheet spells it "Envolpe"; match any env* label.
    if (/^env/i.test(c0)) {
      currentProduct = 'Envelope';
      wts.add(0.5);
      zoneLetters.forEach((letter, col) => {
        if (!letter) return;
        const raw = r[col];
        if (raw === '' || raw == null) return;      // blank cell → not a rate, skip
        const rate = Number(raw);
        if (isFinite(rate) && rate > 0) { ensureZone('Envelope', letter); rateMatrix.Envelope[letter][slabKey(0.5)] = Math.round(rate * 100) / 100; }
      });
      currentProduct = null;
      continue;
    }

    // Weight data row for the current product
    const wt = Number(c0);
    if (currentProduct && currentProduct !== 'Envelope' && isFinite(wt) && wt > 0) {
      wts.add(wt);
      zoneLetters.forEach((letter, col) => {
        if (!letter) return;
        const raw = r[col];
        if (raw === '' || raw == null) return;      // blank cell → not a rate, skip
        const rate = Number(raw);
        if (isFinite(rate) && rate > 0) { ensureZone(currentProduct!, letter); rateMatrix[currentProduct!][letter][slabKey(wt)] = Math.round(rate * 100) / 100; }
      });
    }
  }

  // Country → zone map from the 'ZONE LIST' sheet (3 column-groups of Destination/…/Zone)
  const zlRows = XLSX.utils.sheet_to_json<(string | number)[]>(wb.Sheets['ZONE LIST'], { header: 1, defval: '' });
  const zoneCountries = new Map<string, string[]>();
  const groups = [{ c: 0, z: 4 }, { c: 5, z: 9 }, { c: 10, z: 14 }];
  for (const r of zlRows) {
    for (const g of groups) {
      const country = String(r[g.c] ?? '').trim();
      const zone = String(r[g.z] ?? '').trim().toUpperCase();
      if (!country || country.toLowerCase() === 'destination' || !/^[A-N]$/.test(zone)) continue;
      if (!zoneCountries.has(zone)) zoneCountries.set(zone, []);
      zoneCountries.get(zone)!.push(titleCase(country));
    }
  }

  // Build zones from the letters seen in the rate header
  const letters = [...new Set(zoneLetters.filter(Boolean))].sort();
  const zones: IIntlZone[] = letters.map(letter => ({
    code: letter,
    label: `Zone ${letter}`,
    countries: [...new Set(zoneCountries.get(letter) ?? [])],
    isFallback: false,
  }));

  const sortedWts = [...wts].sort((a, b) => a - b);
  const weightSlabs: IIntlWeightSlab[] = sortedWts.map((wt, i) => ({
    weightFromKg: i === 0 ? 0 : sortedWts[i - 1],
    weightToKg:   wt,
    billingType:  'fixed',
  }));

  return {
    name: NAME,
    partner: 'FEDEX' as const,
    currency: 'INR',
    isActive: true,
    isDefault: true,
    effectiveFrom: EFFECTIVE_FROM,
    effectiveTo: null,
    volumetricDivisor: 5000,
    allInclusive: false,
    fuelSurchargePercent: FEDEX_FUEL_PERCENT,
    gstPercent: DEFAULT_GST_PERCENT,
    products: ['Envelope', 'Pak', 'Package'],
    weightSlabs,
    rateMatrix,
    zones,
  };
}

async function run() {
  const card = parse();
  console.log(`Parsed FedEx card: ${card.zones.length} zones (${card.zones.map(z => z.code).join('')}), ${card.weightSlabs.length} slabs`);
  console.log('Zone country counts:', card.zones.map(z => `${z.code}:${z.countries.length}`).join(' '));

  if (process.env.DRY_RUN === '1') {
    console.log('Sample: Package Zone A 1kg =', card.rateMatrix.Package?.['A']?.['1']);
    console.log('Sample: Pak Zone A 0.5kg =', card.rateMatrix.Pak?.['A']?.['0.5']);
    return;
  }

  await mongoose.connect(process.env.MONGO_URI!);
  console.log('Connected to MongoDB');
  await InternationalRateCard.updateMany(
    { partner: 'FEDEX', isActive: true, deletedAt: null },
    { $set: { isActive: false } },
  );
  await InternationalRateCard.findOneAndUpdate(
    { partner: 'FEDEX', effectiveFrom: EFFECTIVE_FROM },
    { $set: card },
    { upsert: true, new: true },
  );
  console.log('Upserted FedEx rate card.');
  await mongoose.disconnect();
}

run().catch(err => { console.error(err); process.exit(1); });
