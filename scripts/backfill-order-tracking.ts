/**
 * Idempotent backfill: synthesise a single 'created' tracking row for every
 * order that doesn't already have any OrderTracking entries. Safe to re-run.
 *
 * Run:  npx tsx scripts/backfill-order-tracking.ts
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { Order } from '../src/models/orderModel';
import { OrderTracking } from '../src/models/orderTrackingModel';
import { TRACKING_SOURCE } from '../src/constants/order';

async function main() {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI not set');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log('Connected to MongoDB');

  const orders = await Order.find({ deletedAt: null })
    .select('_id status createdAt')
    .lean();
  console.log(`Scanning ${orders.length} orders for missing tracking rows...`);

  let created = 0;
  let skipped = 0;

  for (const order of orders) {
    const exists = await OrderTracking.exists({ orderId: order._id });
    if (exists) { skipped++; continue; }

    await OrderTracking.create({
      orderId:       order._id,
      status:        order.status,
      source:        TRACKING_SOURCE.SYSTEM,
      partnerStatus: null,
      changedBy:     null,
      note:          'Backfilled from order.status',
      createdAt:     order.createdAt,
      updatedAt:     order.createdAt,
    });
    created++;
  }

  console.log(`Done. Created ${created} tracking rows, skipped ${skipped} orders that already had history.`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
