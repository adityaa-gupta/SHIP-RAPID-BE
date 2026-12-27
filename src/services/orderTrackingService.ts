import mongoose from 'mongoose';
import { OrderTracking, IOrderTracking } from '../models/orderTrackingModel';
import { OrderStatus, TrackingSource } from '../constants/order';

export interface OrderTrackingEntry {
  id:            string;
  orderId:       string;
  status:        OrderStatus;
  partnerStatus: string | null;
  source:        TrackingSource;
  changedBy:     { id: string; name: string | null; email: string } | null;
  note:          string | null;
  createdAt:     Date;
}

interface RecordEventInput {
  orderId:         mongoose.Types.ObjectId;
  status:          OrderStatus;
  source:          TrackingSource;
  partnerStatus?:  string | null;
  partnerEventId?: string | null;
  changedBy?:      mongoose.Types.ObjectId | null;
  note?:           string | null;
  occurredAt?:     Date;   // courier's event time; defaults to now
}

interface ListOptions {
  populateChangedBy?: boolean; // admin view → include user info
}

const toEntry = (
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ev: IOrderTracking & { changedBy: any },
): OrderTrackingEntry => ({
  id:            String(ev._id),
  orderId:       String(ev.orderId),
  status:        ev.status,
  partnerStatus: ev.partnerStatus,
  source:        ev.source,
  changedBy:
    ev.changedBy && typeof ev.changedBy === 'object' && 'email' in ev.changedBy
      ? { id: String(ev.changedBy._id), name: ev.changedBy.name ?? null, email: ev.changedBy.email }
      : null,
  note:          ev.note,
  createdAt:     ev.createdAt,
});

class OrderTrackingService {
  /**
   * Append a tracking event. Only writer for the OrderTracking collection.
   * Callers: orderService.bootstrapTracking (creation), orderService.updateOrderStatus
   * (admin / partner_sync / webhook). Controllers must never call this directly.
   */
  async recordEvent(input: RecordEventInput): Promise<IOrderTracking> {
    return OrderTracking.create({
      orderId:        input.orderId,
      status:         input.status,
      source:         input.source,
      partnerStatus:  input.partnerStatus ?? null,
      partnerEventId: input.partnerEventId ?? null,
      changedBy:      input.changedBy     ?? null,
      note:           input.note          ?? null,
      ...(input.occurredAt ? { createdAt: input.occurredAt } : {}),
    });
  }

  /**
   * Timeline for a single order, newest first.
   */
  async listForOrder(
    orderId: mongoose.Types.ObjectId | string,
    opts: ListOptions = {},
  ): Promise<OrderTrackingEntry[]> {
    const query = OrderTracking.find({ orderId }).sort({ createdAt: -1 });
    if (opts.populateChangedBy) query.populate('changedBy', 'name email');
    const events = await query.exec();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (events as any[]).map(toEntry);
  }
}

export default new OrderTrackingService();
