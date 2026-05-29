import 'dotenv/config';
import mongoose from 'mongoose';
import { Pincode } from '../src/models/pincodeModel';
import { DeliveryTypePincode } from '../src/models/deliveryTypePincodeModel';

const BATCH_SIZE = 500;

async function seed() {
  await mongoose.connect(process.env.MONGO_URI!);
  console.log('Connected to MongoDB');

  // Check how many B2B pincodes already exist
  const existing = await DeliveryTypePincode.countDocuments({ deliveryTypeKey: 'b2b', deletedAt: null });
  console.log(`Existing B2B delivery pincodes: ${existing}`);

  // Load all pincodes from the master
  const total = await Pincode.countDocuments();
  console.log(`Total pincodes in master: ${total}`);

  let inserted = 0;
  let skipped  = 0;
  let batch    = 0;

  const cursor = Pincode.find().lean().cursor();
  let docs: { pincode: string; city: string; state: string; district: string }[] = [];

  for await (const pin of cursor) {
    docs.push({
      pincode:  String(pin.pincode),
      city:     pin.city     ?? '',
      state:    pin.state    ?? '',
      district: pin.district ?? '',
    });

    if (docs.length >= BATCH_SIZE) {
      batch++;
      const result = await DeliveryTypePincode.bulkWrite(
        docs.map((d) => ({
          updateOne: {
            filter: { deliveryTypeKey: 'b2b', pincode: d.pincode },
            update: {
              $setOnInsert: {
                deliveryTypeKey: 'b2b',
                pincode:         d.pincode,
                city:            d.city,
                state:           d.state,
                district:        d.district,
                isActive:        true,
                deletedAt:       null,
              },
            },
            upsert: true,
          },
        })),
        { ordered: false },
      );
      inserted += result.upsertedCount ?? 0;
      skipped  += docs.length - (result.upsertedCount ?? 0);
      console.log(`Batch ${batch}: +${result.upsertedCount} inserted (total inserted: ${inserted})`);
      docs = [];
    }
  }

  // Final batch
  if (docs.length > 0) {
    const result = await DeliveryTypePincode.bulkWrite(
      docs.map((d) => ({
        updateOne: {
          filter: { deliveryTypeKey: 'b2b', pincode: d.pincode },
          update: {
            $setOnInsert: {
              deliveryTypeKey: 'b2b',
              pincode:         d.pincode,
              city:            d.city,
              state:           d.state,
              district:        d.district,
              isActive:        true,
              deletedAt:       null,
            },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    );
    inserted += result.upsertedCount ?? 0;
    skipped  += docs.length - (result.upsertedCount ?? 0);
  }

  console.log(`\nDone. Inserted: ${inserted}, Already existed: ${skipped + existing}`);
  await mongoose.disconnect();
}

seed().catch((err) => { console.error(err); process.exit(1); });
