import mongoose from 'mongoose';
import { Order, IOrder } from '../models/orderModel';
import { OrderTracking } from '../models/orderTrackingModel';
import { DeliveryPartner } from '../models/deliveryPartnerModel';
import { getAdapter } from '../lib/couriers/registry';
import { CourierAdapter, CourierError } from '../lib/couriers/CourierAdapter';
import { ORDER_STATUS } from '../constants/order';
import { AuditLog } from '../models/auditLogModel';
import { AUDIT_ACTIONS } from '../constants/auditActions';
import { AppError } from '../lib/AppError';
import orderService from './orderService';

// Orders in these statuses are terminal — stop polling.
const TERMINAL = new Set<string>([ORDER_STATUS.DELIVERED, ORDER_STATUS.RETURNED_TO_ORIGIN, ORDER_STATUS.CANCELLED]);

export interface SyncResult { newEvents: number; statusChanged: boolean }

class TrackingSyncService {
  // Overlapping syncs of one order would each record the same events.
  private inFlight = new Map<string, Promise<SyncResult>>();

  /** Poll all active shipments and append new history events. */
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
        const { statusChanged } = await this.syncOne(order, adapter);
        if (statusChanged) updated += 1;
      } catch (e) {
        console.error(`[tracking-sync] order ${order.orderNumber}: ${(e as Error).message}`);
      }
    }
    console.log(`[tracking-sync] scanned ${orders.length}, updated ${updated}`);
    return { scanned: orders.length, updated };
  }

  /** Admin asks the courier for the latest updates on one order. */
  async refreshOrder(orderId: string, adminId: string): Promise<SyncResult> {
    const order = await Order.findOne({ _id: orderId, deletedAt: null });
    if (!order) throw AppError.notFound('Order');
    if (!order.awb) throw AppError.badRequest('This order has not been sent to a delivery partner yet');
    if (TERMINAL.has(order.status)) throw AppError.badRequest(`Order is ${order.status}, so tracking is closed`);
    const adapter = order.assignedPartnerId ? await this.adapterFor(String(order.assignedPartnerId), new Map()) : null;
    if (!adapter) throw AppError.badRequest('The delivery partner on this order is missing or inactive, so it cannot be tracked from here');

    let result: SyncResult;
    try {
      result = await this.syncOne(order, adapter);
    } catch (err) {
      if (err instanceof CourierError) throw new AppError('PARTNER_API_FAILED', `Could not get tracking: ${err.message}`, err.retryable ? 502 : 400);
      throw err;
    }
    if (result.newEvents > 0) {
      await AuditLog.create({
        action:      AUDIT_ACTIONS.ORDER_TRACKING_REFRESHED,
        performedBy: new mongoose.Types.ObjectId(adminId),
        targetId:    order._id,
        targetModel: 'Order',
        details:     { awb: order.awb, ...result },
      });
    }
    return result;
  }

  private async adapterFor(partnerId: string, cache: Map<string, CourierAdapter>): Promise<CourierAdapter | null> {
    if (cache.has(partnerId)) return cache.get(partnerId)!;
    const partner = await DeliveryPartner.findOne({ _id: partnerId, isActive: true, deletedAt: null }).select('+credentials');
    if (!partner) return null;
    const adapter = getAdapter(partner);
    cache.set(partnerId, adapter);
    return adapter;
  }

  private syncOne(order: IOrder, adapter: CourierAdapter): Promise<SyncResult> {
    const key = String(order._id);
    const running = this.inFlight.get(key);
    if (running) return running;
    const sync = this.pullEvents(order, adapter).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, sync);
    return sync;
  }

  private async pullEvents(order: IOrder, adapter: CourierAdapter): Promise<SyncResult> {
    const result = await adapter.track(order.awb!);

    // Already-recorded courier event ids (dedupe).
    const seen = new Set(
      (await OrderTracking.find({ orderId: order._id, partnerEventId: { $ne: null } }).distinct('partnerEventId'))
        .map((x) => String(x)),
    );

    let newEvents = 0;
    let statusChanged = false;
    for (const ev of result.events) {               // chronological
      if (seen.has(ev.partnerEventId)) continue;
      const changed = await orderService.recordPartnerEvent(String(order._id), ev.mappedStatus, {
        partnerStatus: ev.rawStatus,
        partnerEventId: ev.partnerEventId,
        note: [ev.description, ev.location].filter(Boolean).join(' · ') || undefined,
        occurredAt: ev.occurredAt,
      });
      if (!ev.mappedStatus) console.warn(`[tracking-sync] order ${order.orderNumber}: unknown courier status "${ev.rawStatus}" (${ev.description ?? ''}), status left as is`);
      seen.add(ev.partnerEventId);
      newEvents += 1;
      if (changed) statusChanged = true;
    }
    return { newEvents, statusChanged };
  }
}

export default new TrackingSyncService();
