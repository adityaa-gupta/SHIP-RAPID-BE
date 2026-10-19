import mongoose from 'mongoose';
import { Order, IOrder } from '../models/orderModel';
import { User } from '../models/userModel';
import { DeliveryPartner, IDeliveryPartner } from '../models/deliveryPartnerModel';
import { getAdapter } from '../lib/couriers/registry';
import { CourierError } from '../lib/couriers/CourierAdapter';
import { ORDER_STATUS, TRACKING_SOURCE } from '../constants/order';
import { enqueueDispatch } from '../lib/queue';
import { AppError } from '../lib/AppError';
import orderService from './orderService';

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

  /**
   * BullMQ processor for `place-order-with-partner`. Idempotent & retry-safe:
   * createShipment persists partnerOrderId/boxdWarehouseId mid-flow. Throws on
   * RETRYABLE errors (so BullMQ retries); records dispatchError and returns on
   * non-retryable ones (order stays put).
   */
  async processDispatch(orderId: string): Promise<void> {
    const order = await Order.findOne({ _id: orderId, deletedAt: null });
    if (!order) { console.warn(`[dispatch] order ${orderId} not found`); return; }
    if (order.awb) { console.log(`[dispatch] order ${order.orderNumber} already has AWB — skip`); return; }

    const partner = await this.resolvePartner(order);
    if (!partner || !partner.hasApi) {
      await Order.updateOne({ _id: order._id }, { $set: { dispatchError: 'No active API partner assigned' } });
      console.warn(`[dispatch] order ${order.orderNumber}: no API partner — skipped`);
      return;
    }

    try {
      const adapter = getAdapter(partner);
      const result = await adapter.createShipment(order);

      await Order.updateOne({ _id: order._id }, { $set: {
        assignedPartnerId:     partner._id,
        awb:                   result.awb,
        partnerShipmentId:     result.shipmentId,
        partnerCourierName:    result.courierName,
        partnerCourierKeyword: result.courierKeyword,
        routeCode:             result.routeCode,
        partnerCharges:        result.partnerCharges,
        dispatchError:         null,
      }});

      await orderService.updateOrderStatus(String(order._id), ORDER_STATUS.MANIFEST_GENERATED, {
        source: TRACKING_SOURCE.PARTNER_SYNC,
        partnerStatus: 'shipped',
        note: `Dispatched via ${partner.name} (${result.courierName ?? result.courierKeyword ?? 'courier'}), AWB ${result.awb}`,
      }).catch(() => { /* already manifested → idempotent no-op */ });

      console.log(`[dispatch] order ${order.orderNumber} dispatched, AWB ${result.awb}`);
    } catch (err) {
      const message = err instanceof CourierError ? err.message : (err as Error).message ?? 'Dispatch failed';
      await Order.updateOne({ _id: order._id }, { $set: { dispatchError: message } });
      if (err instanceof CourierError && err.retryable) {
        console.warn(`[dispatch] order ${order.orderNumber} retryable failure: ${message}`);
        throw err;   // let BullMQ retry with backoff
      }
      console.error(`[dispatch] order ${order.orderNumber} failed (non-retryable): ${message}`);
    }
  }

  // ── Admin-triggered actions (synchronous) ─────────────────────────────────

  /** Manually dispatch now (admin "Dispatch" button). Runs the same processor inline. */
  async dispatchNow(orderId: string): Promise<void> {
    await this.processDispatch(orderId);
    const order = await Order.findById(orderId);
    if (order?.dispatchError) throw AppError.badRequest(order.dispatchError);
  }

  /** Download + store the shipping label; returns our Supabase URL. */
  async getLabel(orderId: string): Promise<string> {
    const { order, partner } = await this.loadDispatchable(orderId);
    return getAdapter(partner).getLabel(order);
  }

  /** Cancel the shipment with the partner (or locally if never shipped). */
  async cancelOrder(orderId: string, adminId: string): Promise<void> {
    const order = await Order.findOne({ _id: orderId, deletedAt: null });
    if (!order) throw AppError.notFound('Order');

    if (order.partnerOrderId && order.awb && order.assignedPartnerId) {
      const partner = await this.loadPartner(order.assignedPartnerId);
      if (partner) await getAdapter(partner).cancel(order);
    }
    await orderService.updateOrderStatus(orderId, ORDER_STATUS.CANCELLED, {
      source: TRACKING_SOURCE.ADMIN,
      changedBy: adminId,
      note: order.awb ? 'Cancelled with courier' : 'Cancelled before dispatch',
    }).catch(() => { /* already cancelled → no-op */ });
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
