/**
 * Seed the Boxdlogistics delivery partner (B2C). Idempotent.
 * Token comes from BOXD_API_TOKEN (env) — encrypted at rest here. If absent,
 * the adapter falls back to the env token at call time.
 * Run: npx tsx scripts/seed-boxd-partner.ts
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { DeliveryPartner } from '../src/models/deliveryPartnerModel';
import { encryptJson } from '../src/lib/crypto';

async function run() {
  await mongoose.connect(process.env.MONGO_URI!);
  console.log('Connected to MongoDB');

  const credentials = process.env.BOXD_API_TOKEN
    ? encryptJson({ token: process.env.BOXD_API_TOKEN })
    : null;

  const doc = {
    name: 'Boxdlogistics',
    code: 'boxd',
    isActive: true,
    supportedOrderTypes: ['b2c'],
    baseUrl: process.env.BOXD_BASE_URL ?? 'https://api.boxdlogistics.com',
    preferredCouriers: [],   // set per business preference, e.g. ['xpressbees','delhivery_2kg']
    hasApi: true,
    deletedAt: null,
    ...(credentials ? { credentials } : {}),
  };

  await DeliveryPartner.findOneAndUpdate(
    { code: 'boxd' },
    { $set: doc },
    { upsert: true, new: true },
  );
  console.log(`Upserted Boxd partner (credentials ${credentials ? 'encrypted from env' : 'not set — using env token at runtime'}).`);
  await mongoose.disconnect();
}

run().catch((err) => { console.error(err); process.exit(1); });
