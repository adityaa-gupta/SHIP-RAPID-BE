import { Order, IOrder } from '../models/orderModel';
import { OrderTracking } from '../models/orderTrackingModel';
import { DeliveryPartner } from '../models/deliveryPartnerModel';
import { getAdapter } from '../lib/couriers/registry';
import { CourierAdapter } from '../lib/couriers/CourierAdapter';
import { ORDER_STATUS, TRACKING_SOURCE } from '../constants/order';
import orderService from './orderService';

// Orders in these statuses are terminal — stop polling.
const TERMINAL = new Set<string>([ORDER_STATUS.DELIVERED, ORDER_STATUS.RETURNED_TO_ORIGIN, ORDER_STATUS.CANCELLED]);

class TrackingSyncService {
  /** Poll all active Boxd (and future) shipments and append new history events. */
  async processAll(): Promise<{ scanned: number; updated: number }> {
    const orders = await Order.find({
      deletedAt: null,
      awb: { $ne: null },
      assignedPartnerId: { $ne: null },
      status: { $nin: [...TERMINAL] },
    });

    const adapterCache = new Map<string, CourierAdapter>();
    let updated = 0;

    for (const order of orders) {
      try {
        const adapter = await this.adapterFor(String(order.assignedPartnerId), adapterCache);
        if (!adapter) continue;
        const did = await this.syncOne(order, adapter);
        if (did) updated += 1;
      } catch (e) {
        console.error(`[tracking-sync] order ${order.orderNumber}: ${(e as Error).message}`);
      }
    }
    console.log(`[tracking-sync] scanned ${orders.length}, updated ${updated}`);
    return { scanned: orders.length, updated };
  }

  private async adapterFor(partnerId: string, cache: Map<string, CourierAdapter>): Promise<CourierAdapter | null> {
    if (cache.has(partnerId)) return cache.get(partnerId)!;
    const partner = await DeliveryPartner.findOne({ _id: partnerId, isActive: true, deletedAt: null }).select('+credentials');
    if (!partner) return null;
    const adapter = getAdapter(partner);
    cache.set(partnerId, adapter);
    return adapter;
  }

  private async syncOne(order: IOrder, adapter: CourierAdapter): Promise<boolean> {
    const result = await adapter.track(order.awb!);

    // Already-recorded courier event ids (dedupe).
    const seen = new Set(
      (await OrderTracking.find({ orderId: order._id, partnerEventId: { $ne: null } }).distinct('partnerEventId'))
        .map((x) => String(x)),
    );

    let applied = false;
    for (const ev of result.events) {               // chronological
      if (seen.has(ev.partnerEventId)) continue;
      try {
        await orderService.updateOrderStatus(String(order._id), ev.mappedStatus, {
          source: TRACKING_SOURCE.PARTNER_SYNC,
          partnerStatus: ev.rawStatus,
          partnerEventId: ev.partnerEventId,
          note: [ev.description, ev.location].filter(Boolean).join(' · ') || undefined,
        });
        seen.add(ev.partnerEventId);
        applied = true;
      } catch {
        // CONFLICT = mapped status equals current (consecutive same-status event);
        // no transition recorded — idempotent, safe to re-check next sync.
        seen.add(ev.partnerEventId);
      }
    }
    return applied;
  }
}

export default new TrackingSyncService();
