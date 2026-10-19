import trackingSyncService from '../services/trackingSyncService';

// BullMQ processor: poll all active shipments and append new tracking events.
export async function processTrackingSyncJob(): Promise<void> {
  await trackingSyncService.processAll();
}
