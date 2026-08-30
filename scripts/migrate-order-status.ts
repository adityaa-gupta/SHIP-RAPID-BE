/**
 * Migrate existing orders + tracking rows from the old unified courier enum
 * to the new operational status enum. Idempotent (only rewrites old values).
 *
 * Run: npx tsx scripts/migrate-order-status.ts
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { Order } from '../src/models/orderModel';
import { OrderTracking } from '../src/models/orderTrackingModel';

// Old value -> new value. Best-effort mapping; the new set has no explicit
// delivered/cancelled terminals, so those map to the nearest operational stage.
const MAP: Record<string, string> = {
  created:          'NEW_ORDER',
  manifested:       'MANIFEST_GENERATED',
  picked_up:        'ORDER_SHIPPED',
  in_transit:       'AWB_ACTIVATED',
  out_for_delivery: 'DELIVERY_ATTEMPTED',
  delivered:        'DELIVERY_ATTEMPTED',        // no DELIVERED in new set
  rto_initiated:    'FAILED_DELIVERY_ATTEMPTED',
  rto_in_transit:   'RTO_IN_TRANSIT',
  rto_delivered:    'RETURNED_TO_ORIGIN',
  cancelled:        'NEW_ORDER',                 // no CANCELLED in new set
  lost:             'RTO_IN_TRANSIT',            // no LOST in new set
  exception:        'FAILED_DELIVERY_ATTEMPTED', // no EXCEPTION in new set
};

async function migrateCollection(model: typeof Order | typeof OrderTracking, label: string) {
  let updated = 0;
  for (const [oldVal, newVal] of Object.entries(MAP)) {
    const res = await (model as typeof Order).updateMany(
      { status: oldVal },
      { $set: { status: newVal } },
    );
    if (res.modifiedCount) {
      console.log(`  ${label}: ${oldVal} -> ${newVal}  (${res.modifiedCount})`);
      updated += res.modifiedCount;
    }
  }
  console.log(`  ${label}: ${updated} row(s) migrated.`);
  return updated;
}

async function run() {
  await mongoose.connect(process.env.MONGO_URI!);
  console.log('Connected to MongoDB');

  console.log('Migrating orders…');
  await migrateCollection(Order, 'orders');

  console.log('Migrating order_trackings…');
  await migrateCollection(OrderTracking, 'order_trackings');

  // Report any residual unknown values (should be none)
  const leftover = await Order.distinct('status', { status: { $nin: Object.values(MAP) } });
  const known = new Set(Object.values(MAP));
  const stillOld = leftover.filter((s) => !known.has(String(s)) && MAP[String(s)]);
  if (stillOld.length) console.log('⚠ residual old statuses:', stillOld);

  await mongoose.disconnect();
  console.log('Done.');
}

run().catch((err) => { console.error(err); process.exit(1); });
