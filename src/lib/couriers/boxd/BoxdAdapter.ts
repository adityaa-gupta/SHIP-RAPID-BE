import crypto from 'crypto';
import axios from 'axios';
import {
  CourierAdapter, CreateShipmentResult, RateOption, RateInput, TrackingResult,
  TrackingEvent, NdrRecord, NdrActionInput, NdrActionResult, CourierError,
  DispatchQuote, CreateShipmentOptions,
} from '../CourierAdapter';
import { IOrder, Order } from '../../../models/orderModel';
import { IDeliveryPartner } from '../../../models/deliveryPartnerModel';
import { BoxdWarehouse } from '../../../models/boxdWarehouseModel';
import { decryptJson } from '../../crypto';
import { uploadToPath } from '../../storage';
import { mapBoxdStatus } from './boxdStatusMap';
import { BoxdClient } from './boxdClient';

const DEFAULT_BASE = 'https://api.boxdlogistics.com';

// Boxd's rate API lists couriers that are inactive for the account, so shipping
// can take several attempts. Bounded so a request can't walk the whole list.
const MAX_SHIP_ATTEMPTS = 15;
// Runs after another courier call in the same request, so it must not wait the full 30 s.
const CANCEL_ORDER_TIMEOUT_MS = 10_000;

// NDR action paths differ across Boxd docs — kept as config constants.
// TODO: confirm the correct production paths with Boxd before go-live (spec §12 Q1).
const NDR_PATHS = {
  reattempt:     '/seller/v1/ndr-action/reattempt/',
  address_update:'/api/v1/ndr/ndr-action/address_update/',
  generic:       (action: string) => `/seller/v1/ndr/${action}/`,
};

// Phone without ISD code: digits only, last 10.
function phoneNoIsd(phone?: string | null): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.slice(-10);
}

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

// Exported for testing: Phone-without-ISD (digits only, last 10).
export function boxdPhoneNoIsd(phone?: string | null): string { return phoneNoIsd(phone); }

// NDR success is judged ONLY on `success === true` (and courier_response.success
// when present) — never on HTTP status or `detail` text.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function judgeNdrSuccess(data: any): boolean {
  const cr = data?.courier_response;
  return data?.success === true && (cr?.success === undefined || cr?.success === true);
}

export class BoxdAdapter implements CourierAdapter {
  readonly code = 'boxd';
  private client: BoxdClient;
  private preferredCouriers: string[];

  constructor(partner: IDeliveryPartner) {
    const baseUrl = partner.baseUrl || process.env.BOXD_BASE_URL || DEFAULT_BASE;
    let token: string | undefined;
    if (partner.credentials) {
      try { token = decryptJson<{ token: string }>(partner.credentials).token; } catch { /* fall through */ }
    }
    token = token || process.env.BOXD_API_TOKEN;
    if (!token) throw new CourierError('Boxd token not configured', { code: 'BOXD_NO_TOKEN' });
    this.client = new BoxdClient(baseUrl, token);
    this.preferredCouriers = partner.preferredCouriers ?? [];
  }

  // ── Warehouse (lazy create, reuse) ──────────────────────────────────────────
  private addressHash(p: IOrder['pickup']): string {
    const norm = [p.line1, p.line2, p.city, p.state, p.pincode].map(x => String(x ?? '').trim().toLowerCase()).join('|');
    return crypto.createHash('sha256').update(norm).digest('hex');
  }

  async ensureWarehouse(order: IOrder): Promise<number> {
    const p = order.pickup;
    const hash = this.addressHash(p);
    const existing = await BoxdWarehouse.findOne({ addressHash: hash });
    if (existing) return existing.boxdWarehouseId;

    const warehouseName = `shl-${String(order.endClientId).slice(-6)}-${hash.slice(0, 10)}`;
    const body = {
      full_name: p.companyName || 'Ship-Rapid Pickup',
      warehouse_name: warehouseName,
      address_line1: p.line1,
      city: p.city,
      state: p.state,
      pincode: p.pincode,
      country: 'India',
      phone_number: phoneNoIsd(p.phone),
      same_as_rto_address: true,
    };

    try {
      const res = await this.client.post<{ id: number; warehouse_code: string }>('/seller/v1/warehouse/create/', body);
      await BoxdWarehouse.create({
        endClientId: order.endClientId, addressHash: hash, warehouseName,
        boxdWarehouseId: res.id, warehouseCode: res.warehouse_code ?? null,
      });
      return res.id;
    } catch (err) {
      // Duplicate-name 400 → the warehouse already exists on Boxd; we just don't
      // have the mapping. There's no list-by-name endpoint, so surface clearly.
      if (err instanceof CourierError && err.httpStatus === 400 && /already exists/i.test(err.message)) {
        throw new CourierError(`Boxd warehouse '${warehouseName}' exists on the account but is unmapped locally — map it manually`, { code: 'BOXD_WAREHOUSE_UNMAPPED', httpStatus: 400, raw: err.raw });
      }
      throw err;
    }
  }

  // ── Order payload (public for testing) ──────────────────────────────────────
  buildOrderPayload(order: IOrder, warehouseId: number) {
    const a = order.recipient.address;
    const dims = order.package.dimensions;
    const isCod = order.paymentMode === 'cod';
    return {
      order_number: order.orderNumber,
      warehouse_id: warehouseId,
      shipping_name: order.recipient.name,
      shipping_phone_number: phoneNoIsd(order.recipient.phone),
      shipping_address_line1: a.line1,
      shipping_address_line2: a.line2 ?? '',
      shipping_landmark: '',
      shipping_pincode: a.pincode,
      shipping_city: a.city,
      shipping_state: a.state,
      shipping_country: 'India',
      // billing = shipping (no separate billing captured)
      billing_name: order.recipient.name,
      billing_phone_number: phoneNoIsd(order.recipient.phone),
      billing_address_line1: a.line1,
      billing_address_line2: a.line2 ?? '',
      billing_pincode: a.pincode,
      billing_city: a.city,
      billing_state: a.state,
      billing_country: 'India',
      customer_name: order.recipient.name,
      customer_phone_number: phoneNoIsd(order.recipient.phone),
      customer_email: '',
      package_length_in_cm: String(dims?.length ?? ''),
      package_breadth_in_cm: String(dims?.width ?? ''),
      package_height_in_cm: String(dims?.height ?? ''),
      package_weight_in_gm: String(order.package.weightGrams),  // real grams
      payment_mode: order.paymentMode,
      is_cod: isCod,
      cod_collectable_amount: isCod ? order.codAmount : 0,
      total_amount: order.orderAmount,
      subtotal_amount: order.orderAmount,
      is_reverse: order.shipmentType === 'reverse',
      products: [{
        sku: order.sku || 'ITEM',
        name: order.package.description || 'Item',
        quantity: Math.max(1, order.noOfBoxes || 1),
        unit_price: order.productValue ?? order.orderAmount ?? 0,
        hsn_code: order.hsnCode ?? '',
        weight_in_gm: order.package.weightGrams,
      }],
    };
  }

  // ── Rate + courier selection ────────────────────────────────────────────────
  async getRate(input: RateInput): Promise<RateOption[]> {
    const raw = await this.client.get<Array<Record<string, unknown>>>('/seller/v1/rate-calculator/', {
      payment_mode: input.paymentMode,
      pickup_pincode: input.pickupPincode,
      shipping_pincode: input.deliveryPincode,
      package_length_in_cm: input.lengthCm,
      package_breadth_in_cm: input.widthCm,
      package_height_in_cm: input.heightCm,
      package_weight_in_gm: input.weightGrams,
      ...(input.paymentMode === 'cod' ? { cod_collectable_amount: input.codAmount ?? 0 } : {}),
    });
    return (raw ?? []).map((o) => ({
      courierId: num(o.courier_id),
      courierName: String(o.courier_name ?? ''),
      courierKeyword: String(o.courier_keyword ?? ''),
      freightCharges: num(o.freight_charges),
      codCharges: num(o.cod_charges),
      totalCharges: num(o.total_charges),
      zone: o.zone ? String(o.zone) : undefined,
      estimatedDeliveryDate: o.estimated_delivery_date ? String(o.estimated_delivery_date) : undefined,
      chargedWeightInGm: o.charged_weight_in_gm != null ? num(o.charged_weight_in_gm) : undefined,
    }));
  }

  async checkServiceability(input: RateInput): Promise<boolean> {
    const options = await this.getRate(input);
    return options.length > 0;
  }

  /** Order to try couriers in: preferred list first (in order), then cheapest. */
  rankCouriers(options: RateOption[]): RateOption[] {
    const rank = (o: RateOption) => {
      const i = this.preferredCouriers.indexOf(o.courierKeyword);
      return i === -1 ? Number.MAX_SAFE_INTEGER : i;
    };
    return [...options].sort((a, b) => rank(a) - rank(b) || a.totalCharges - b.totalCharges);
  }

  async getDispatchQuote(order: IOrder): Promise<DispatchQuote> {
    const options = await this.getRate(this.rateInputFromOrder(order));
    return {
      serviceable: options.length > 0,
      reason: options.length > 0 ? null : 'No courier available on this route',
      couriers: options.sort((a, b) => a.totalCharges - b.totalCharges),
    };
  }

  private rateInputFromOrder(order: IOrder): RateInput {
    const d = order.package.dimensions;
    return {
      paymentMode: order.paymentMode,
      pickupPincode: order.pickup.pincode,
      deliveryPincode: order.recipient.address.pincode,
      lengthCm: num(d?.length), widthCm: num(d?.width), heightCm: num(d?.height),
      weightGrams: order.package.weightGrams,
      codAmount: order.codAmount,
    };
  }

  // ── Create shipment (B2C only; warehouse → create → rate → ship) ────────────
  async createShipment(order: IOrder, opts: CreateShipmentOptions = {}): Promise<CreateShipmentResult> {
    if (order.orderType !== 'b2c') {
      throw new CourierError('Boxd is B2C only — cannot dispatch this order', { code: 'BOXD_NOT_B2C' });
    }

    // 1. Warehouse (idempotent bookkeeping persisted on the order)
    const warehouseId = order.boxdWarehouseId ?? await this.ensureWarehouse(order);
    if (!order.boxdWarehouseId) {
      await Order.updateOne({ _id: order._id }, { $set: { boxdWarehouseId: warehouseId } });
    }

    // 2. Create Boxd order (skip if already created — retry-safe). Persist id immediately.
    let partnerOrderId = order.partnerOrderId;
    if (!partnerOrderId) {
      const created = await this.client.post<{ id: number | string; is_valid: boolean }>('/seller/v1/order/create/', this.buildOrderPayload(order, warehouseId));
      partnerOrderId = String(created.id);
      await Order.updateOne({ _id: order._id }, { $set: { partnerOrderId } });
      if (created.is_valid === false) {
        throw new CourierError('Boxd marked the order is_valid=false (incomplete shipping/billing/phone data)', { code: 'BOXD_INVALID_ORDER', httpStatus: 400 });
      }
    }

    // 3. Rate → candidate couriers. An explicit choice is never substituted.
    const options = await this.getRate(this.rateInputFromOrder(order));
    const candidates = opts.courierId != null
      ? options.filter(o => o.courierId === opts.courierId)
      : this.rankCouriers(options).slice(0, MAX_SHIP_ATTEMPTS);
    if (candidates.length === 0) {
      throw new CourierError(
        opts.courierId != null ? 'The selected courier is no longer available on this route' : 'No courier options returned (route not serviceable by Boxd)',
        { code: 'BOXD_NOT_SERVICEABLE', httpStatus: 400 },
      );
    }

    // 4. Ship (assigns AWB). Only a 400 (courier rejected the order) moves on to
    // the next courier; a timeout/5xx may have booked it, so that must surface.
    type ShipResponse = { shipment_id: number | string; awb_number: string; courier_name: string; courier_keyword: string; route_code: string; freight_charges: number; cod_charges: number; total_charges: number };
    let shipped: ShipResponse | null = null;
    let chosen = candidates[0];
    let lastError: CourierError | null = null;
    for (const candidate of candidates) {
      try {
        shipped = await this.client.post<ShipResponse>('/seller/v1/order/ship/', { order_id: partnerOrderId, courier_id: candidate.courierId });
        chosen = candidate;
        break;
      } catch (err) {
        if (!(err instanceof CourierError) || err.httpStatus !== 400) throw err;
        // Every courier draws on the same wallet, so trying the rest can't help.
        if (/wallet|insufficient (balance|funds)/i.test(err.message)) throw err;
        // Boxd also uses 400 for "couldn't confirm this booking, check the order status
        // before trying again". It may be booked, so another courier could book it twice.
        if (/(couldn.?t|could not|unable to) confirm|check the order status/i.test(err.message)) {
          throw new CourierError(
            `Could not confirm the booking with ${candidate.courierName}, so it may already be booked. Check this order in the Boxd dashboard before sending it again.`,
            { code: 'BOXD_UNCONFIRMED', httpStatus: 400, raw: err.raw },
          );
        }
        lastError = err;
      }
    }
    if (!shipped) {
      if (candidates.length === 1) throw lastError;
      throw new CourierError(`None of ${candidates.length} couriers accepted the order. Last reason: ${lastError?.message}`, { code: 'BOXD_ALL_REJECTED', httpStatus: 400, raw: lastError?.raw });
    }

    return {
      awb: String(shipped.awb_number),
      shipmentId: shipped.shipment_id != null ? String(shipped.shipment_id) : null,
      courierName: shipped.courier_name ?? chosen.courierName,
      courierKeyword: shipped.courier_keyword ?? chosen.courierKeyword,
      routeCode: shipped.route_code ?? null,
      partnerCharges: {
        freight: num(shipped.freight_charges), cod: num(shipped.cod_charges), total: num(shipped.total_charges),
      },
    };
  }

  // ── Tracking ────────────────────────────────────────────────────────────────
  async track(awb: string): Promise<TrackingResult> {
    const arr = await this.client.get<Array<Record<string, unknown>>>('/seller/v1/order/tracking/', { awb_number: awb });
    const s = arr?.[0] ?? {};
    const history = Array.isArray(s.tracking_history) ? s.tracking_history as Array<Record<string, unknown>> : [];
    const events: TrackingEvent[] = history
      .map((h) => ({
        partnerEventId: String(h.id),
        rawStatus: String(h.status ?? ''),
        mappedStatus: mapBoxdStatus(String(h.status ?? '')),
        description: h.description ? String(h.description) : undefined,
        location: h.location ? String(h.location) : undefined,
        datetime: h.datetime ? String(h.datetime) : undefined,
      }))
      .sort((a, b) => String(a.datetime).localeCompare(String(b.datetime)));
    return {
      currentRawStatus: String(s.status ?? ''),
      isRto: Boolean(s.is_rto),
      rtoAwb: s.rto_awb_number ? String(s.rto_awb_number) : null,
      events,
    };
  }

  // ── Label → download PDF → store in Supabase, return OUR url ─────────────────
  async getLabel(order: IOrder): Promise<string> {
    if (!order.partnerOrderId) throw new CourierError('Order not dispatched to Boxd yet', { code: 'BOXD_NO_ORDER', httpStatus: 400 });
    const res = await this.client.post<{ download_url?: string; detail?: string; unshipped_ids?: unknown[] }>(
      '/seller/v1/order/label/', { order_ids: [Number(order.partnerOrderId) || order.partnerOrderId] },
    );
    if (!res.download_url) throw new CourierError(res.detail || 'Boxd returned no label url', { code: 'BOXD_LABEL', httpStatus: 400, raw: res });
    const pdf = await axios.get<ArrayBuffer>(res.download_url, { responseType: 'arraybuffer', timeout: 30_000 });
    const url = await uploadToPath(`orders/${String(order._id)}`, 'label', Buffer.from(pdf.data), `label-${order.orderNumber}.pdf`, 'application/pdf');
    await Order.updateOne({ _id: order._id }, { $set: { labelUrl: url } });
    return url;
  }

  // ── Cancel ──────────────────────────────────────────────────────────────────
  async cancel(order: IOrder): Promise<void> {
    if (!order.awb) return;                       // never shipped — see cancelUnshippedOrder
    // Returning quietly here would report a live shipment as cancelled.
    if (!order.partnerOrderId) throw new CourierError('Boxd order id is missing, so the shipment cannot be cancelled from here', { code: 'BOXD_NO_ORDER', httpStatus: 400 });
    const res = await this.client.post<{ detail?: string }>('/seller/v1/order/cancel-shipment/', {
      order_id: Number(order.partnerOrderId) || order.partnerOrderId, awb_number: order.awb,
    });
    if (!/cancelled successfully/i.test(res.detail ?? '')) {
      throw new CourierError(res.detail || 'Boxd cancel failed', { code: 'BOXD_CANCEL', httpStatus: 400, raw: res });
    }
  }

  /** Boxd refuses this when the order has an AWB, so it can never cancel a live shipment. */
  async cancelUnshippedOrder(partnerOrderId: string): Promise<void> {
    type Result = { detail?: string; cancelled?: { order_id: number | string }[]; skipped?: { order_id: number | string; reason?: string; message?: string }[] };
    let res: Result;
    try {
      res = await this.client.post<Result>('/seller/v1/order/cancel/', { order_ids: [Number(partnerOrderId) || partnerOrderId] }, CANCEL_ORDER_TIMEOUT_MS);
    } catch (err) {
      // When nothing was cancelled Boxd answers 400, with the reason in `skipped`.
      if (!(err instanceof CourierError) || err.httpStatus !== 400 || !Array.isArray(err.raw?.skipped)) throw err;
      res = err.raw as Result;
    }
    const isOurs = (o: { order_id: number | string }) => String(o.order_id) === partnerOrderId;
    if (res.cancelled?.some(isOurs)) return;
    const refused = res.skipped?.find(isOurs);
    if (refused?.reason === 'already_cancelled') return;
    throw new CourierError(refused?.message || res.detail || 'Boxd did not confirm the cancellation', { code: 'BOXD_CANCEL_ORDER', httpStatus: 400, raw: res });
  }

  // ── NDR ─────────────────────────────────────────────────────────────────────
  async getNdr(awbs: string[]): Promise<NdrRecord[]> {
    const arr = await this.client.get<Array<Record<string, unknown>>>('/seller/v1/ndr/by-awbs/', { awb_numbers: awbs.join(',') });
    return (arr ?? []).map((n) => ({
      ndrId: (n.id as string | number),
      shipmentId: (n.shipment_id as string | number),
      reason: String(n.reason ?? ''),
      status: String(n.status ?? ''),
      actionCount: num(n.ndr_action_count),
      raw: n,
    }));
  }

  private ndrBody(input: NdrActionInput) {
    return {
      ndr_id: input.ndrId,
      action_date: input.actionDate ?? new Date().toISOString(),
      action_by: input.actionBy ?? 'system',
      remarks: input.remarks ?? '',
      updated_address_line1: input.updatedAddressLine1,
      updated_address_line2: input.updatedAddressLine2,
      updated_city: input.updatedCity,
      updated_state: input.updatedState,
      updated_pincode: input.updatedPincode,
      updated_mobile: input.updatedMobile,
    };
  }

  // Success is judged ONLY on `success === true` (and courier_response.success
  // when present) — never on HTTP status or `detail` text (Boxd returns 400 +
  // "NDR updated successfully" + success:false on upstream courier errors).
  private async ndrAction(path: string, input: NdrActionInput): Promise<NdrActionResult> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let data: any;
    try {
      data = await this.client.post(path, this.ndrBody(input));
    } catch (err) {
      if (err instanceof CourierError) data = err.raw;   // 400 bodies carry the success flag
      else throw err;
    }
    const ok = judgeNdrSuccess(data);
    return {
      success: ok,
      message: ok ? (data?.detail ?? 'OK') : (data?.courier_response?.detail ?? data?.detail ?? 'NDR action failed'),
      raw: data,
    };
  }

  reattempt(input: NdrActionInput)     { return this.ndrAction(NDR_PATHS.reattempt, input); }
  updateAddress(input: NdrActionInput) { return this.ndrAction(NDR_PATHS.address_update, input); }
  updateMobile(input: NdrActionInput)  { return this.ndrAction(NDR_PATHS.generic('update_mobile'), input); }
  requestRto(input: NdrActionInput)    { return this.ndrAction(NDR_PATHS.generic('rto'), input); }
}
