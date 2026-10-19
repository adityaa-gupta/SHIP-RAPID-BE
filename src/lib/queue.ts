import { Queue } from 'bullmq';
import IORedis from 'ioredis';

// BullMQ queues for courier dispatch + tracking. Redis-guarded: if REDIS_URL is
// absent (e.g. local dev without Redis), enqueue is a warning no-op so the API
// server still boots. The worker (worker.ts) requires Redis to run.

export const QUEUE_NAMES = {
  dispatch: 'place-order-with-partner',
  tracking: 'tracking-sync',
} as const;

const REDIS_URL = process.env.REDIS_URL;

let connection: IORedis | null = null;
export function getConnection(): IORedis | null {
  if (!REDIS_URL) return null;
  if (!connection) {
    connection = new IORedis(REDIS_URL, { maxRetriesPerRequest: null });
    connection.on('error', (e) => console.error('[redis] error:', e.message));
  }
  return connection;
}

let dispatchQueue: Queue | null = null;
export function getDispatchQueue(): Queue | null {
  const conn = getConnection();
  if (!conn) return null;
  if (!dispatchQueue) dispatchQueue = new Queue(QUEUE_NAMES.dispatch, { connection: conn });
  return dispatchQueue;
}

let trackingQueue: Queue | null = null;
export function getTrackingQueue(): Queue | null {
  const conn = getConnection();
  if (!conn) return null;
  if (!trackingQueue) trackingQueue = new Queue(QUEUE_NAMES.tracking, { connection: conn });
  return trackingQueue;
}

/** Enqueue a courier dispatch for an order. No-op (warn) if Redis isn't configured. */
export async function enqueueDispatch(orderId: string): Promise<void> {
  const q = getDispatchQueue();
  if (!q) {
    console.warn(`[queue] REDIS_URL not set — dispatch NOT enqueued for order ${orderId}`);
    return;
  }
  await q.add('dispatch', { orderId }, {
    attempts: 5,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: true,
    removeOnFail: 200,
  });
}

/** Register the repeatable tracking-sync job (~every 4h). Called from the worker. */
export async function scheduleTrackingSync(): Promise<void> {
  const q = getTrackingQueue();
  if (!q) return;
  // BullMQ v6 job scheduler (replaces the old add({ repeat }) API).
  await q.upsertJobScheduler(
    'tracking-sync-scheduler',
    { every: 4 * 60 * 60 * 1000 },
    { name: 'sync', opts: { removeOnComplete: true, removeOnFail: 50 } },
  );
}
