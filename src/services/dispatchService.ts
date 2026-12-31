import mongoose from 'mongoose';
import { Order, IOrder } from '../models/orderModel';
import { User } from '../models/userModel';
import { DeliveryPartner, IDeliveryPartner } from '../models/deliveryPartnerModel';
import { getAdapter } from '../lib/couriers/registry';
import { CourierError, RateOption } from '../lib/couriers/CourierAdapter';
import { ORDER_STATUS, TRACKING_SOURCE, OrderStatus } from '../constants/order';
import { AuditLog } from '../models/auditLogModel';
import { AUDIT_ACTIONS } from '../constants/auditActions';
import { enqueueDispatch } from '../lib/queue';
import { AppError } from '../lib/AppError';
import orderService from './orderService';

// A crashed process must not lock an order forever. Longer than any real dispatch.
const DISPATCH_LOCK_MS = 10 * 60 * 1000;

const CLOSED_STATUSES: OrderStatus[] = [
  ORDER_STATUS.CANCELLED, ORDER_STATUS.DELIVERED, ORDER_STATUS.RETURNED_TO_ORIGIN,
];

export interface DispatchOption {
  partnerId: string;
  name: string;
  code: string;
  available: boolean;
  reason: string | null;
  couriers: RateOption[];
}

export interface DispatchChoice {
  partnerId: string;
  courierId?: number | null;
}

class DispatchService {
  /** Load an active partner WITH decrypted-capable credentials field. */
  private async loadPartner(id: mongoose.Types.ObjectId | string): Promise<IDeliveryPartner | null> {
    return DeliveryPartner.findOne({ _id: id, isActive: true, deletedAt: null }).select('+credentials');
  }

  /** Resolve the partner for an order: explicit on order, else the client's auto-assigned partner. */
  private async resolvePartner(order: IOrder): Promise<IDeliveryPartner | null> {
    if (order.assignedPartnerId) return this.loadPartner(order.assignedPartnerId);
    const client = await User.findById(order.endClientId).select('assignedDeliveryPartnerId');
    if (client?.assignedDeliveryPartnerId) return this.loadPartner(client.assignedDeliveryPartnerId);
    return null;
  }

  /** Enqueue a dispatch for a B2C order (no-op without Redis). Called after order creation. */
  async maybeEnqueueDispatch(orderId: string, orderType: string): Promise<void> {
    if (orderType !== 'b2c') return;   // Boxd is B2C-only; other types not auto-dispatched yet
    await enqueueDispatch(orderId);
  }

  /** Partners able to take this order, each with live serviceability and rates. Read-only. */
  async getDispatchOptions(orderId: string): Promise<DispatchOption[]> {
    const order = await Order.findOne({ _id: orderId, deletedAt: null });
    if (!order) throw AppError.notFound('Order');
    this.assertDispatchable(order);

    const partners = await DeliveryPartner.find({
      isActive: true, hasApi: true, deletedAt: null, supportedOrderTypes: order.orderType,
    }).select('+credentials').sort({ name: 1 });

    // One partner being down must not hide the others.
    return Promise.all(partners.map(async (partner): Promise<DispatchOption> => {
      const base = { partnerId: String(partner._id), name: partner.name, code: partner.code };
      try {
        const quote = await getAdapter(partner).getDispatchQuote(order);
        return { ...base, available: quote.serviceable, reason: quote.reason, couriers: quote.couriers };
      } catch (err) {
        console.error(`[dispatch] quote from ${partner.code} for ${order.orderNumber} failed: ${(err as Error).message}`);
        return { ...base, available: false, reason: `Could not reach partner: ${(err as Error).message}`, couriers: [] };
      }
    }));
  }

  private assertDispatchable(order: IOrder): void {
    if (order.awb) throw AppError.conflict(`Order already sent — AWB ${order.awb}`);
    if (CLOSED_STATUSES.includes(order.status)) throw AppError.badRequest(`Order is ${order.status} and cannot be sent to a partner`);
    if (order.orderType === 'international') throw AppError.badRequest('International orders are not sent through domestic partners');
  }

  private unlocked() {
    return { $or: [{ dispatchingAt: null }, { dispatchingAt: { $lt: new Date(Date.now() - DISPATCH_LOCK_MS) } }] };
  }

  /** Atomically claim the order so two requests can't both book a shipment. */
  private async claim(orderId: string): Promise<IOrder | null> {
    return Order.findOneAndUpdate(
      {
        _id: orderId, deletedAt: null, awb: null, status: { $nin: CLOSED_STATUSES },
        ...this.unlocked(),
      },
      { $set: { dispatchingAt: new Date() } },
      { new: true },
    );
  }

  /** Book the shipment on a claimed order and record the result. Always releases the claim. */
  private async book(order: IOrder, partner: IDeliveryPartner, courierId?: number | null): Promise<string> {
    try {
      const result = await getAdapter(partner).createShipment(order, { courierId });

      await Order.updateOne({ _id: order._id }, { $set: {
        assignedPartnerId:     partner._id,
        awb:                   result.awb,
        partnerShipmentId:     result.shipmentId,
        partnerCourierName:    result.courierName,
        partnerCourierKeyword: result.courierKeyword,
        routeCode:             result.routeCode,
        partnerCharges:        result.partnerCharges,
        dispatchError:         null,
        // Ids from an earlier failed Boxd attempt don't belong to this shipment. Keep
        // the order id aside so an admin can delete the unshipped copy on Boxd.
        ...(partner.code !== 'boxd' ? {
          partnerOrderId: null, boxdWarehouseId: null,
          ...(order.partnerOrderId ? { leftoverBoxdOrderId: order.partnerOrderId } : {}),
        } : {}),
      }});
      console.log(`[dispatch] order ${order.orderNumber} dispatched via ${partner.code}, AWB ${result.awb}`);

      if (partner.code !== 'boxd' && order.partnerOrderId) await this.cancelLeftoverBoxdOrder(order, order.partnerOrderId);

      await orderService.updateOrderStatus(String(order._id), ORDER_STATUS.MANIFEST_GENERATED, {
        source: TRACKING_SOURCE.PARTNER_SYNC,
        partnerStatus: 'shipped',
        note: `Dispatched via ${partner.name} (${result.courierName ?? result.courierKeyword ?? 'courier'}), AWB ${result.awb}`,
      }).catch((e: Error) => {
        // CONFLICT = already manifested. Anything else: the shipment is booked, so don't fail the dispatch.
        if (!(e instanceof AppError && e.code === 'CONFLICT')) console.error(`[dispatch] status update for ${order.orderNumber} failed: ${e.message}`);
      });
      return result.awb;
    } catch (err) {
      await Order.updateOne({ _id: order._id }, { $set: { dispatchError: (err as Error).message ?? 'Dispatch failed' } });
      throw err;
    } finally {
      await Order.updateOne({ _id: order._id }, { $set: { dispatchingAt: null } });
    }
  }

  /**
   * BullMQ processor for `place-order-with-partner` (auto routing). Throws on
   * RETRYABLE errors (so BullMQ retries); non-retryable ones stay in dispatchError.
   */
  async processDispatch(orderId: string): Promise<void> {
    const order = await this.claim(orderId);
    if (!order) { console.warn(`[dispatch] order ${orderId} missing, already sent, closed or in progress — skip`); return; }

    const partner = await this.resolvePartner(order);
    if (!partner || !partner.hasApi) {
      await Order.updateOne({ _id: order._id }, { $set: { dispatchError: 'No active API partner assigned', dispatchingAt: null } });
      console.warn(`[dispatch] order ${order.orderNumber}: no API partner — skipped`);
      return;
    }

    try {
      await this.book(order, partner);
    } catch (err) {
      const retryable = err instanceof CourierError && err.retryable;
      console.error(`[dispatch] order ${order.orderNumber} failed (${retryable ? 'will retry' : 'non-retryable'}): ${(err as Error).message}`);
      if (retryable) throw err;   // let BullMQ retry with backoff
    }
  }

  // ── Admin-triggered actions (synchronous) ─────────────────────────────────

  /** Admin sends the order to the partner (and optionally courier) they picked. */
  async dispatchNow(orderId: string, adminId: string, choice: DispatchChoice): Promise<void> {
    const existing = await Order.findOne({ _id: orderId, deletedAt: null });
    if (!existing) throw AppError.notFound('Order');
    this.assertDispatchable(existing);

    const partner = await this.loadPartner(choice.partnerId);
    if (!partner || !partner.hasApi) throw AppError.badRequest('Selected partner is inactive or has no API integration');
    if (!partner.supportedOrderTypes.includes(existing.orderType)) {
      throw AppError.badRequest(`${partner.name} does not handle ${existing.orderType} orders`);
    }

    const order = await this.claim(orderId);
    if (!order) throw AppError.conflict('This order is already being sent. Refresh in a moment.');

    let awb: string;
    try {
      awb = await this.book(order, partner, choice.courierId);
    } catch (err) {
      if (err instanceof CourierError) throw new AppError('PARTNER_API_FAILED', `${partner.name}: ${err.message}`, err.retryable ? 502 : 400);
      throw err;
    }

    await AuditLog.create({
      action:      AUDIT_ACTIONS.ORDER_DISPATCHED,
      performedBy: new mongoose.Types.ObjectId(adminId),
      targetId:    order._id,
      targetModel: 'Order',
      details:     { partner: partner.name, courierId: choice.courierId ?? null, awb },
    });
  }

  /** Download + store the shipping label; returns our Supabase URL. */
  async getLabel(orderId: string): Promise<string> {
    const { order, partner } = await this.loadDispatchable(orderId);
    return getAdapter(partner).getLabel(order);
  }

  /**
   * Every admin cancellation goes through here. A shipped order is cancelled with
   * the courier first; if the courier refuses, our status stays unchanged.
   * `skipCourier` is for shipments already cancelled in the courier's own portal.
   */
  async cancelOrder(orderId: string, adminId: string, opts: { note?: string; skipCourier?: boolean } = {}) {
    const existing = await Order.findOne({ _id: orderId, deletedAt: null });
    if (!existing) throw AppError.notFound('Order');
    if (existing.status === ORDER_STATUS.CANCELLED) throw AppError.conflict('Order is already cancelled');

    const callCourier = Boolean(existing.awb) && !opts.skipCourier;
    if (callCourier && CLOSED_STATUSES.includes(existing.status)) {
      throw AppError.badRequest(`Order is ${existing.status}, so the shipment can no longer be cancelled`);
    }

    // Same lock as dispatch: never cancel while a booking is in flight, or twice at once.
    const order = await Order.findOneAndUpdate(
      { _id: orderId, deletedAt: null, status: existing.status, awb: existing.awb ?? null, ...this.unlocked() },
      { $set: { dispatchingAt: new Date() } },
      { new: true },
    );
    if (!order) throw AppError.conflict('This order is being sent or cancelled right now. Refresh in a moment.');

    try {
      let outcome = 'Cancelled before dispatch';
      if (callCourier) outcome = `Cancelled with ${await this.cancelWithCourier(order)}, AWB ${order.awb}`;
      else if (order.awb) outcome = `Cancelled here only; courier not contacted, AWB ${order.awb}`;

      // Boxd cancels only the shipment; its order goes back to "new" and could be shipped again.
      const boxdOrderId = order.partnerOrderId ?? order.leftoverBoxdOrderId;
      if (boxdOrderId) {
        await Order.updateOne({ _id: order._id }, { $set: { leftoverBoxdOrderId: boxdOrderId } });
        await this.cancelLeftoverBoxdOrder(order, boxdOrderId);
      }

      return await orderService.updateOrderStatus(orderId, ORDER_STATUS.CANCELLED, {
        source: TRACKING_SOURCE.ADMIN,
        changedBy: adminId,
        note: opts.note ? `${opts.note} (${outcome})` : outcome,
      });
    } finally {
      await Order.updateOne({ _id: order._id }, { $set: { dispatchingAt: null } });
    }
  }

  /**
   * Best effort: cancel the unshipped copy on Boxd. On success the admin warning
   * (leftoverBoxdOrderId) goes away; otherwise it stays. Never throws, because the
   * booking or cancellation it follows has already happened. The result is only logged:
   * timeline notes are visible to clients.
   */
  private async cancelLeftoverBoxdOrder(order: IOrder, boxdOrderId: string): Promise<void> {
    try {
      const boxd = await DeliveryPartner.findOne({ code: 'boxd', deletedAt: null }).select('+credentials');
      const adapter = boxd && getAdapter(boxd);
      if (!adapter?.cancelUnshippedOrder) throw new Error('Boxd is not set up');
      await adapter.cancelUnshippedOrder(boxdOrderId);
      await Order.updateOne({ _id: order._id }, { $set: {
        leftoverBoxdOrderId: null,
        // A cancelled Boxd order can't be shipped, so a reopened order needs a new one.
        ...(order.awb ? {} : { partnerOrderId: null }),
      }});
      console.log(`[dispatch] unshipped Boxd order ${boxdOrderId} of ${order.orderNumber} cancelled`);
    } catch (err) {
      console.error(`[dispatch] could not cancel Boxd order ${boxdOrderId} of ${order.orderNumber}: ${(err as Error).message}`);
    }
  }

  /** Returns the partner's name; throws if the courier did not confirm. */
  private async cancelWithCourier(order: IOrder): Promise<string> {
    const partner = order.assignedPartnerId ? await this.loadPartner(order.assignedPartnerId) : null;
    if (!partner) throw AppError.badRequest('The courier partner on this order is missing or inactive. Cancel with the courier directly.');
    try {
      await getAdapter(partner).cancel(order);
    } catch (err) {
      if (!(err instanceof CourierError)) throw err;
      // After a timeout the courier may still have cancelled it, so don't claim it was refused.
      throw err.retryable
        ? new AppError('PARTNER_API_FAILED', `No clear answer from ${partner.name} (${err.message}). Check with them whether it was cancelled.`, 502)
        : new AppError('PARTNER_API_FAILED', `${partner.name} did not cancel the shipment: ${err.message}`, 400);
    }
    return partner.name;
  }

  private async loadDispatchable(orderId: string) {
    const order = await Order.findOne({ _id: orderId, deletedAt: null });
    if (!order) throw AppError.notFound('Order');
    if (!order.assignedPartnerId) throw AppError.badRequest('Order has no assigned courier partner');
    const partner = await this.loadPartner(order.assignedPartnerId);
    if (!partner) throw AppError.badRequest('Assigned partner is inactive or missing');
    return { order, partner };
  }
}

export default new DispatchService();
