import 'dotenv/config';
import mongoose from 'mongoose';
import * as XLSX from 'xlsx';
import path from 'path';
import { B2CServiceability } from '../src/models/b2cServiceabilityModel';
import { Pincode } from '../src/models/pincodeModel';
import type { ServiceabilityType } from '../src/models/b2cServiceabilityModel';

const XLSX_PATH = path.resolve(__dirname, '../../seedingData.xlsx');
const SHEET_NAME = 'B2C_Serviceability';
const BATCH_SIZE = 500;

// Sheet layout (confirmed):
// Row 0: Title row (skip)
// Row 1: Headers — Pincode | State | City | FM Incoming Center | LM Dispatch Center | Prepaid | COD | Serviceability
// Row 2+: Data
const COL = {
  PINCODE:        0,
  STATE:          1,
  CITY:           2,
  FM_CENTER:      3,
  LM_CENTER:      4,
  PREPAID:        5,
  COD:            6,
  SERVICEABILITY: 7,
};

function toTitleCase(str: string): string {
  if (!str) return str;
  return String(str).toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
}

function bool(val: unknown): boolean {
  const s = String(val ?? '').toLowerCase().trim();
  return s === 'yes' || s === 'y' || s === 'true' || s === '1';
}

function mapServiceability(val: unknown): ServiceabilityType {
  const s = String(val ?? '').trim().toLowerCase();
  if (s.includes('fm') && s.includes('lm')) return 'FM + LM';
  if (s.includes('fm')) return 'FM Only';
  if (s.includes('lm')) return 'LM Only';
  return 'FM + LM';
}

async function seedB2CServiceability() {
  const workbook = XLSX.readFile(XLSX_PATH);
  const sheet = workbook.Sheets[SHEET_NAME];
  if (!sheet) {
    throw new Error(`Sheet "${SHEET_NAME}" not found. Available: ${workbook.SheetNames.join(', ')}`);
  }

  const rows = XLSX.utils.sheet_to_json<(string | number)[]>(sheet, { header: 1, defval: '' });
  // Skip row 0 (title) and row 1 (header) — data starts at row 2
  const dataRows = rows.slice(2);
  console.log(`Total data rows: ${dataRows.length}`);

  // Get all known pincodes for active/inactive determination
  const knownPincodes = new Set(
    (await Pincode.find({}, 'pincode').lean()).map(p => p.pincode),
  );
  console.log(`Known pincodes in DB: ${knownPincodes.size}`);

  let processed = 0;
  let skipped   = 0;
  const ops: mongoose.mongo.AnyBulkWriteOperation[] = [];

  for (const row of dataRows) {
    const rawPin = String(row[COL.PINCODE] ?? '').trim().replace(/\D/g, '').padStart(6, '0');
    if (!rawPin || rawPin === '000000' || rawPin.length !== 6) { skipped++; continue; }

    const pincode = rawPin;
    const state   = toTitleCase(String(row[COL.STATE]   ?? ''));
    const city    = toTitleCase(String(row[COL.CITY]    ?? ''));
    const fmRaw   = String(row[COL.FM_CENTER]           ?? '').trim();
    const lmRaw   = String(row[COL.LM_CENTER]           ?? '').trim();

    const doc = {
      pincode,
      state,
      city,
      fmCenter:       fmRaw || null,
      lmCenter:       lmRaw || null,
      prepaid:        bool(row[COL.PREPAID]),
      cod:            bool(row[COL.COD]),
      serviceability: mapServiceability(row[COL.SERVICEABILITY]),
      status:         knownPincodes.has(pincode) ? 'active' : 'inactive',
      deletedAt:      null,
    };

    ops.push({
      updateOne: {
        filter: { pincode },
        update: { $set: doc },
        upsert: true,
      },
    });

    processed++;

    if (ops.length >= BATCH_SIZE) {
      await B2CServiceability.bulkWrite(ops);
      ops.length = 0;
      process.stdout.write(`\rProcessed ${processed}…`);
    }
  }

  if (ops.length > 0) {
    await B2CServiceability.bulkWrite(ops);
  }

  const active   = await B2CServiceability.countDocuments({ status: 'active' });
  const inactive = await B2CServiceability.countDocuments({ status: 'inactive' });
  console.log(`\nDone. Processed: ${processed}, skipped: ${skipped}`);
  console.log(`Active: ${active}, Inactive: ${inactive}`);
}

async function seed() {
  await mongoose.connect(process.env.MONGO_URI!);
  console.log('Connected to MongoDB');
  await seedB2CServiceability();
  await mongoose.disconnect();
  console.log('Finished.');
}

seed().catch(err => { console.error(err); process.exit(1); });
