import 'dotenv/config';
import mongoose from 'mongoose';
import { DeliveryTypeModel } from '../src/models/deliveryTypeModel';
import { DeliveryTypePincode } from '../src/models/deliveryTypePincodeModel';
import { B2CServiceability } from '../src/models/b2cServiceabilityModel';

const DELIVERY_TYPE_SEED = [
  {
    key:         'b2b',
    name:        'B2B (Business to Business)',
    description: 'Business-to-business shipments, typically bulk cargo with docket-based pricing.',
    isActive:    true,
    config:      { maxWeightKg: 500, minWeightKg: 0.5 },
  },
  {
    key:         'b2c',
    name:        'B2C (Business to Consumer)',
    description: 'Direct-to-consumer deliveries with weight-slab pricing and COD support.',
    isActive:    true,
    config:      { maxWeightKg: 30, minWeightKg: 0.1 },
  },
  {
    key:         'sdd',
    name:        'SDD (Same Day Delivery)',
    description: 'Same-day delivery within a city or metro area, typically lightweight packages.',
    isActive:    true,
    config:      { maxWeightKg: 5, minWeightKg: 0.1 },
  },
  {
    key:         'ndd',
    name:        'NDD (Next Day Delivery)',
    description: 'Next-day guaranteed delivery across serviceable pincodes.',
    isActive:    true,
    config:      { maxWeightKg: 20, minWeightKg: 0.1 },
  },
  {
    key:         'hyperlocal',
    name:        'Hyperlocal',
    description: 'Ultra-short-distance same-hour or within-4-hour deliveries.',
    isActive:    true,
    config:      { maxWeightKg: 2, minWeightKg: 0.1 },
  },
  {
    key:         'international',
    name:        'International',
    description: 'Cross-border shipments via international courier partners.',
    isActive:    true,
    config:      { maxWeightKg: 70, minWeightKg: 0.1 },
  },
];

const BATCH_SIZE = 500;

async function seedDeliveryTypes() {
  for (const dt of DELIVERY_TYPE_SEED) {
    await DeliveryTypeModel.findOneAndUpdate(
      { key: dt.key },
      { $set: dt },
      { upsert: true, new: true },
    );
    console.log(`Upserted delivery type: ${dt.key}`);
  }
}

async function seedB2CPincodes() {
  const existing = await DeliveryTypePincode.countDocuments({ deliveryTypeKey: 'b2c', deletedAt: null });
  if (existing > 0) {
    console.log(`B2C pincodes already seeded (${existing} records) — skipping.`);
    return;
  }

  const activeRecords = await B2CServiceability.find({ status: 'active', deletedAt: null })
    .select('pincode state city fmCenter lmCenter')
    .lean();

  console.log(`Seeding ${activeRecords.length} B2C serviceable pincodes…`);
  let count = 0;
  const ops: mongoose.mongo.AnyBulkWriteOperation[] = [];

  for (const rec of activeRecords) {
    ops.push({
      updateOne: {
        filter: { deliveryTypeKey: 'b2c', pincode: rec.pincode },
        update: {
          $set: {
            deliveryTypeKey: 'b2c',
            pincode:         rec.pincode,
            state:           rec.state,
            city:            rec.city,
            district:        rec.city, // B2CServiceability uses city; district mirrors it
            isActive:        true,
            deletedAt:       null,
          },
        },
        upsert: true,
      },
    });
    count++;

    if (ops.length >= BATCH_SIZE) {
      await DeliveryTypePincode.bulkWrite(ops);
      ops.length = 0;
      process.stdout.write(`\rB2C pincodes: ${count}…`);
    }
  }

  if (ops.length > 0) await DeliveryTypePincode.bulkWrite(ops);
  console.log(`\nSeeded ${count} B2C serviceable pincodes.`);
}

async function seed() {
  await mongoose.connect(process.env.MONGO_URI!);
  console.log('Connected to MongoDB');
  await seedDeliveryTypes();
  await seedB2CPincodes();
  await mongoose.disconnect();
  console.log('Done.');
}

seed().catch(err => { console.error(err); process.exit(1); });
