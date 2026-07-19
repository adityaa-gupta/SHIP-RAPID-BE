import 'dotenv/config';
import mongoose from 'mongoose';
import * as XLSX from 'xlsx';
import path from 'path';
import { InternationalRateCard } from '../src/models/internationalRateCardModel';
import { slabKey } from '../src/lib/internationalFreightCalculator';
import type { IIntlWeightSlab, IntlRateMatrix } from '../src/models/internationalRateCardModel';

// SPECIAL - UK GPX MODE — single UK lane, all-in rate, Doc/Non-Doc, 0.1 kg slabs.
const XLSX_PATH = path.resolve(__dirname, '../../SPECIAL - UK GPX MODE All IN RATE - EFFECTVE FROM 23TH JUNE 2026.xlsx');
const NAME = 'GPX UK — All-In (WEF 23 Jun 2026)';
const EFFECTIVE_FROM = new Date('2026-06-23');

function parse() {
  const wb = XLSX.readFile(XLSX_PATH);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<(string | number)[]>(sheet, { header: 1, defval: '' });

  // Find the header row (Product | WT SLAB | RATE)
  const headerIdx = rows.findIndex(r => String(r[0]).toLowerCase().includes('product'));
  const dataRows = rows.slice(headerIdx + 1);

  // product → sorted list of { wt, rate }
  const byProduct = new Map<string, { wt: number; rate: number }[]>();

  for (const r of dataRows) {
    const product = String(r[0] ?? '').trim();
    const wtRaw = Number(r[1]);
    const rate = Number(r[2]);
    if (!product || !isFinite(wtRaw) || !isFinite(rate) || wtRaw <= 0) continue;
    const wt = Number(wtRaw.toFixed(1)); // GPX slabs are 0.1 kg steps (fix float noise)
    if (!byProduct.has(product)) byProduct.set(product, []);
    byProduct.get(product)!.push({ wt, rate });
  }

  const products = [...byProduct.keys()];

  // Weight slabs — union of all wt values across products, ascending.
  const allWts = [...new Set([...byProduct.values()].flat().map(x => x.wt))].sort((a, b) => a - b);
  const weightSlabs: IIntlWeightSlab[] = allWts.map((wt, i) => ({
    weightFromKg: i === 0 ? 0 : allWts[i - 1],
    weightToKg:   wt,
    billingType:  'fixed',
  }));

  // rateMatrix[product]['UK'][slabKey] = rate
  const rateMatrix: IntlRateMatrix = {};
  for (const [product, list] of byProduct) {
    rateMatrix[product] = { UK: {} };
    for (const { wt, rate } of list) rateMatrix[product].UK[slabKey(wt)] = rate;
  }

  return {
    name: NAME,
    partner: 'GPX' as const,
    currency: 'INR',
    isActive: true,
    isDefault: true,
    effectiveFrom: EFFECTIVE_FROM,
    effectiveTo: null,
    volumetricDivisor: 5000,
    allInclusive: true,           // rates already include fuel/GST/surcharges
    fuelSurchargePercent: null,
    gstPercent: null,
    products,
    weightSlabs,
    rateMatrix,
    // GPX is a single UK lane — NOT a catch-all. Non-UK destinations must stay unpriced.
    zones: [
      { code: 'UK', label: 'United Kingdom', countries: ['United Kingdom', 'UK', 'Great Britain', 'England', 'Scotland', 'Wales', 'Northern Ireland'], isFallback: false },
    ],
  };
}

async function run() {
  const card = parse();
  console.log(`Parsed GPX card: ${card.products.length} products [${card.products.join(', ')}], ${card.weightSlabs.length} slabs`);

  if (process.env.DRY_RUN === '1') {
    console.log(JSON.stringify({ ...card, rateMatrix: '(omitted)' }, null, 2));
    const sampleProduct = card.products[0];
    console.log('Sample rates:', {
      product: sampleProduct,
      '0.5kg': card.rateMatrix[sampleProduct]?.UK?.['0.5'],
      '2kg':   card.rateMatrix[sampleProduct]?.UK?.['2'],
    });
    return;
  }

  await mongoose.connect(process.env.MONGO_URI!);
  console.log('Connected to MongoDB');
  // Supersede any prior active GPX card, then upsert this effective version.
  await InternationalRateCard.updateMany(
    { partner: 'GPX', isActive: true, deletedAt: null },
    { $set: { isActive: false } },
  );
  await InternationalRateCard.findOneAndUpdate(
    { partner: 'GPX', effectiveFrom: EFFECTIVE_FROM },
    { $set: card },
    { upsert: true, new: true },
  );
  console.log('Upserted GPX UK rate card.');
  await mongoose.disconnect();
}

run().catch(err => { console.error(err); process.exit(1); });
