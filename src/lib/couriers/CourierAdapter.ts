import { IOrder } from '../../models/orderModel';
import { OrderStatus } from '../../constants/order';

// Shared courier-adapter contract. Every partner (Boxd, future Delhivery/Ekart…)
// implements this; partner HTTP calls happen ONLY inside an adapter.

export interface PartnerCharges { freight: number; cod: number; total: number }

export interface CreateShipmentResult {
  awb: string;
  shipmentId: string | null;
  courierName: string | null;
  courierKeyword: string | null;
  routeCode: string | null;
  partnerCharges: PartnerCharges | null;
}

export interface RateOption {
  courierId: number;
  courierName: string;
  courierKeyword: string;
  freightCharges: number;
  codCharges: number;
  totalCharges: number;
  zone?: string;
  estimatedDeliveryDate?: string;
  chargedWeightInGm?: number;
}

export interface RateInput {
  paymentMode: 'cod' | 'prepaid';
  pickupPincode: string;
  deliveryPincode: string;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightGrams: number;
  codAmount?: number;         // required by Boxd's rate API when paymentMode = cod
}

// What a partner can offer for one specific order (admin "Send to partner" screen).
export interface DispatchQuote {
  serviceable: boolean;
  reason: string | null;      // why not serviceable
  couriers: RateOption[];     // selectable couriers, cheapest first; empty = partner has no choice/rates
}

export interface CreateShipmentOptions {
  courierId?: number | null;  // ship with exactly this courier; omit = adapter picks
}

// One mapped tracking event from a courier's history.
export interface TrackingEvent {
  partnerEventId: string;     // courier's history-entry id (dedupe key)
  mappedStatus: OrderStatus | null;  // mapped into our enum; null = unknown code, history only
  rawStatus: string;          // courier's raw status text
  description?: string;
  location?: string;
  datetime?: string;
  occurredAt?: Date;          // set only when the courier's timezone is known
}

export interface TrackingResult {
  currentRawStatus: string;
  isRto: boolean;
  rtoAwb: string | null;
  events: TrackingEvent[];    // chronological
}

export interface NdrRecord {
  ndrId: string | number;
  shipmentId: string | number;
  reason: string;
  status: string;             // action_required | ndr_initiated | ndr_closed | ndr_rto
  actionCount: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  raw: any;
}

export interface NdrActionResult {
  success: boolean;
  message: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  raw: any;
}

export interface NdrActionInput {
  ndrId: string | number;
  actionDate?: string;       // ISO 8601
  actionBy?: string;
  remarks?: string;
  updatedAddressLine1?: string;
  updatedAddressLine2?: string;
  updatedCity?: string;
  updatedState?: string;
  updatedPincode?: string;
  updatedMobile?: string;
}

export interface CourierAdapter {
  readonly code: string;

  createShipment(order: IOrder, opts?: CreateShipmentOptions): Promise<CreateShipmentResult>;
  getDispatchQuote(order: IOrder): Promise<DispatchQuote>;   // read-only
  track(awb: string): Promise<TrackingResult>;
  getRate(input: RateInput): Promise<RateOption[]>;
  checkServiceability(input: RateInput): Promise<boolean>;
  getLabel(order: IOrder): Promise<string>;   // returns OUR Supabase URL
  cancel(order: IOrder): Promise<void>;
  /** Cancel an order that exists at the partner but has no live shipment. Throws if not confirmed. */
  cancelUnshippedOrder?(partnerOrderId: string): Promise<void>;

  // NDR
  getNdr(awbs: string[]): Promise<NdrRecord[]>;
  reattempt(input: NdrActionInput): Promise<NdrActionResult>;
  updateAddress(input: NdrActionInput): Promise<NdrActionResult>;
  updateMobile(input: NdrActionInput): Promise<NdrActionResult>;
  requestRto(input: NdrActionInput): Promise<NdrActionResult>;
}

// Normalized adapter error. Retryable = 5xx / timeout / network.
export class CourierError extends Error {
  readonly code: string;
  readonly httpStatus: number | null;
  readonly retryable: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly raw: any;
  constructor(message: string, opts: { code?: string; httpStatus?: number | null; retryable?: boolean; raw?: unknown } = {}) {
    super(message);
    this.name = 'CourierError';
    this.code = opts.code ?? 'COURIER_ERROR';
    this.httpStatus = opts.httpStatus ?? null;
    this.retryable = opts.retryable ?? false;
    this.raw = opts.raw;
  }
}
