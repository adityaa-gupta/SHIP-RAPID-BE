import 'dotenv/config';
import mongoose from 'mongoose';
import { Worker } from 'bullmq';
import { getConnection, scheduleTrackingSync, QUEUE_NAMES } from './lib/queue';
import { processDispatchJob } from './jobs/placeOrderWithPartner';
import { processTrackingSyncJob } from './jobs/trackingSync';

// Separate process from the API server (same image). Run: npm run worker.
async function main() {
  const connection = getConnection();
  if (!connection) {
    console.error('[worker] REDIS_URL is not set — cannot start worker. Set REDIS_URL and retry.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log('[worker] connected to MongoDB');

  new Worker(QUEUE_NAMES.dispatch, async (job) => processDispatchJob(job.data), { connection, concurrency: 5 });
  new Worker(QUEUE_NAMES.tracking, async () => processTrackingSyncJob(), { connection, concurrency: 1 });

  await scheduleTrackingSync();
  console.log('[worker] started — dispatch + tracking-sync workers running');
}

main().catch((err) => { console.error('[worker] fatal:', err); process.exit(1); });
