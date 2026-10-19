/**
 * Seed the XpressBees delivery partner (B2C). Idempotent.
 * Reads all 5 account credentials from env (XB_<CODE>_*) and encrypts them at rest.
 * Run: npx tsx scripts/seed-xpressbees-partner.ts
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { DeliveryPartner } from '../src/models/deliveryPartnerModel';
import { encryptJson } from '../src/lib/crypto';
import type { XbAccount, XbAccountCode } from '../src/lib/couriers/xpressbees/xpressBeesClient';

const CODES: XbAccountCode[] = ['SDD', 'SFC', 'NDD', 'RVP', 'AIR'];

async function run() {
  await mongoose.connect(process.env.MONGO_URI!);
  console.log('Connected to MongoDB');

  const accounts: Partial<Record<XbAccountCode, XbAccount>> = {};
  for (const code of CODES) {
    const username        = process.env[`XB_${code}_USERNAME`];
    const password        = process.env[`XB_${code}_PASSWORD`];
    const secretkey       = process.env[`XB_${code}_SECRETKEY`];
    const xbKey           = process.env[`XB_${code}_XBKEY`];
    const businessAccount = process.env[`XB_${code}_BUSINESS_ACCOUNT`] ?? '';
    const pickupVendorCode = process.env[`XB_${code}_PICKUP_VENDOR_CODE`];
    if (username && password && secretkey && xbKey) {
      accounts[code] = { username, password, secretkey, xbKey, businessAccount, pickupVendorCode };
    } else {
      console.warn(`  ⚠ ${code}: missing env vars — account skipped`);
    }
  }

  const configured = Object.keys(accounts);
  if (!configured.length) {
    console.error('No XpressBees credentials found in env. Set XB_<CODE>_USERNAME/PASSWORD/SECRETKEY/XBKEY.');
    process.exit(1);
  }

  const credentials = encryptJson(accounts);

  await DeliveryPartner.findOneAndUpdate(
    { code: 'xpressbees' },
    {
      $set: {
        name: 'XpressBees',
        code: 'xpressbees',
        isActive: true,
        supportedOrderTypes: ['b2c', 'sdd', 'ndd'],
        baseUrl: '',
        preferredCouriers: [],
        hasApi: true,
        credentials,
        deletedAt: null,
      },
    },
    { upsert: true, new: true },
  );

  console.log(`Upserted XpressBees partner with accounts: ${configured.join(', ')}`);
  await mongoose.disconnect();
}

run().catch((err) => { console.error(err); process.exit(1); });
