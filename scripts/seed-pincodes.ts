import 'dotenv/config';
import mongoose from 'mongoose';
import * as XLSX from 'xlsx';
import path from 'path';
import { Pincode } from '../src/models/pincodeModel';

const XLSX_PATH = path.resolve(__dirname, '../../seedingData.xlsx');
const SHEET_NAME = 'All_India_Pincode List';
const BATCH_SIZE = 500;

function toTitleCase(str: string): string {
  if (!str) return str;
  return String(str)
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

interface RawRow {
  name:      string;
  pincode:   number | string;
  district:  string;
  statename: string;
}

async function seedPincodes() {
  const workbook = XLSX.readFile(XLSX_PATH);
  const sheet = workbook.Sheets[SHEET_NAME];
  if (!sheet) {
    throw new Error(`Sheet "${SHEET_NAME}" not found in workbook`);
  }

  const rows = XLSX.utils.sheet_to_json<RawRow>(sheet);
  console.log(`Loaded ${rows.length} rows from sheet "${SHEET_NAME}"`);

  let inserted = 0;
  let batchNum = 0;

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    batchNum++;
    const batch = rows.slice(i, i + BATCH_SIZE);

    const ops = batch.map((row) => ({
      updateOne: {
        filter: { pincode: String(row.pincode).padStart(6, '0') },
        update: {
          $set: {
            pincode:  String(row.pincode).padStart(6, '0'),
            city:     toTitleCase(String(row.name ?? '')),
            district: toTitleCase(String(row.district ?? '')),
            state:    toTitleCase(String(row.statename ?? '')),
          },
        },
        upsert: true,
      },
    }));

    await Pincode.bulkWrite(ops);
    inserted += batch.length;
    console.log(`Batch ${batchNum}: upserted ${inserted}/${rows.length} pincodes`);
  }

  console.log(`Done. Total rows processed: ${inserted}`);
}

async function main() {
  await mongoose.connect(process.env.MONGO_URI!);
  console.log('Connected to MongoDB');
  await seedPincodes();
  await mongoose.disconnect();
  console.log('Disconnected.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
