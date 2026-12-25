import {
  CourierAdapter, CreateShipmentResult, RateOption, RateInput, TrackingResult,
  TrackingEvent, NdrRecord, NdrActionInput, NdrActionResult, CourierError,
  DispatchQuote,
} from '../CourierAdapter';
import { IOrder } from '../../../models/orderModel';
import { IDeliveryPartner } from '../../../models/deliveryPartnerModel';
import { decryptJson } from '../../crypto';
import { XpressBeesClient, XbAccount, XbAccountCode } from './xpressBeesClient';
import { mapXbStatus } from './xpressBeesStatusMap';

// XpressBees account → service type code for the manifest API.
// Confirmed via live probing: SD, SFC, NDD, SDD, AIR pass validation; SC/ND do not.
const ACCOUNT_SERVICE_TYPE: Record<string, string> = {
  SDD: 'SDD',
  NDD: 'NDD',
  SFC: 'SFC',
  RVP: 'RVP',
  AIR: 'AIR',
};

// Delivery pincodes per account (~11.7k entries, one API call) — cached in-process.
const PINCODE_TTL_MS = 6 * 60 * 60 * 1000;
const pincodeCache = new Map<XbAccountCode, { pincodes: Set<string>; expiresAt: number }>();

function phoneDigits(phone?: string | null): string {
  return String(phone ?? '').replace(/\D/g, '').slice(-10);
}

// "25-12-2026 12:37:15", Indian time.
export function parseXbDate(value: string): Date | undefined {
  const m = /^(\d{2})-(\d{2})-(\d{4}) (\d{2}:\d{2}:\d{2})$/.exec(value.trim());
  if (!m) return undefined;
  const d = new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4]}+05:30`);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function gramsToKg(grams: number): number {
  return parseFloat((grams / 1000).toFixed(3));
}

type EncryptedCredentials = Partial<Record<XbAccountCode, XbAccount>>;

function loadAccounts(partner: IDeliveryPartner): Partial<Record<XbAccountCode, XbAccount>> {
  // 1. Try encrypted DB credentials first
  if (partner.credentials) {
    try {
      return decryptJson<EncryptedCredentials>(partner.credentials);
    } catch { /* fall through */ }
  }

  // 2. Fallback to env vars (same pattern as xb-test/.env)
  const codes: XbAccountCode[] = ['SDD', 'SFC', 'NDD', 'RVP', 'AIR'];
  const result: Partial<Record<XbAccountCode, XbAccount>> = {};
  for (const code of codes) {
    const username = process.env[`XB_${code}_USERNAME`];
    const password = process.env[`XB_${code}_PASSWORD`];
    const secretkey = process.env[`XB_${code}_SECRETKEY`];
    const xbKey    = process.env[`XB_${code}_XBKEY`];
    const businessAccount = process.env[`XB_${code}_BUSINESS_ACCOUNT`] ?? '';
    const pickupVendorCode = process.env[`XB_${code}_PICKUP_VENDOR_CODE`];
    if (username && password && secretkey && xbKey) {
      result[code] = { username, password, secretkey, xbKey, businessAccount, pickupVendorCode };
    }
  }
  return result;
}

export class XpressBeesAdapter implements CourierAdapter {
  readonly code = 'xpressbees';
  private client: XpressBeesClient;
  private accounts: Partial<Record<XbAccountCode, XbAccount>>;

  constructor(partner: IDeliveryPartner) {
    this.accounts = loadAccounts(partner);
    if (Object.keys(this.accounts).length === 0) {
      throw new CourierError('XpressBees: no account credentials configured', { code: 'XB_NO_CREDENTIALS' });
    }
    this.client = new XpressBeesClient(this.accounts);
  }

  private getAccountCreds(code: XbAccountCode): XbAccount {
    const acct = this.accounts[code];
    if (!acct) throw new CourierError(`XpressBees account '${code}' not configured`, { code: 'XB_NO_ACCOUNT' });
    return acct;
  }

  // Pick the XpressBees account code based on order type + shipment type.
  private pickAccountCode(order: IOrder): XbAccountCode {
    if (order.shipmentType === 'reverse') return 'RVP';
    switch (order.orderType) {
      case 'sdd': return 'SDD';
      case 'ndd': return 'NDD';
      default:    return 'SFC';
    }
  }

  // ── Rate ────────────────────────────────────────────────────────────────────
  // XpressBees has no public rate API — return empty (Boxd handles rates for B2C).
  async getRate(_input: RateInput): Promise<RateOption[]> {
    return [];
  }

  async checkServiceability(_input: RateInput): Promise<boolean> {
    return true; // Rate check not available; dispatch call will fail if unserviceable.
  }

  private async deliveryPincodes(code: XbAccountCode): Promise<Set<string>> {
    const cached = pincodeCache.get(code);
    if (cached && cached.expiresAt > Date.now()) return cached.pincodes;
    const list = await this.client.checkPincodeServiceability(code) as Array<{ pincode?: string | number }>;
    const pincodes = new Set(list.map(p => String(p.pincode)));
    if (pincodes.size > 0) pincodeCache.set(code, { pincodes, expiresAt: Date.now() + PINCODE_TTL_MS });
    return pincodes;
  }

  async getDispatchQuote(order: IOrder): Promise<DispatchQuote> {
    const code = this.pickAccountCode(order);
    this.getAccountCreds(code);
    // The list covers forward deliveries only; reverse pickups can't be pre-checked.
    if (code === 'RVP') return { serviceable: true, reason: null, couriers: [] };
    const pincode = order.recipient.address.pincode;
    const serviceable = (await this.deliveryPincodes(code)).has(pincode);
    return { serviceable, reason: serviceable ? null : `Does not deliver to ${pincode}`, couriers: [] };
  }

  // ── Create shipment ─────────────────────────────────────────────────────────
  async createShipment(order: IOrder): Promise<CreateShipmentResult> {
    const accountCode = this.pickAccountCode(order);
    const acct = this.getAccountCreds(accountCode);
    const serviceType = ACCOUNT_SERVICE_TYPE[accountCode] ?? 'SC';
    const isCod = order.paymentMode === 'cod';
    const deliveryTypeForAwb = isCod ? 'COD' : 'PREPAID';

    const isRvp = accountCode === 'RVP';

    // Step 1 + 2: generate AWB batch and pick first AWB
    // RVP uses ServiceType: 'REVERSE' for AWB generation; all others use 'FORWARD'
    const awbServiceType = isRvp ? 'REVERSE' : 'FORWARD';
    const batchId = await this.client.generateAwbBatch(accountCode, {
      businessUnit:  'ECOM',
      serviceType:   awbServiceType,
      deliveryType:  deliveryTypeForAwb,   // must match the series fetch below
    });
    const awbs = await this.client.getAwbSeries(accountCode, batchId, {
      businessUnit: 'ECOM',
      serviceType:  awbServiceType,
      deliveryType: deliveryTypeForAwb,
    });
    const awb = awbs[0];

    // Build shared shipment payload
    const p = order.pickup;
    const r = order.recipient;
    const ra = r.address;
    const dims = order.package.dimensions;
    const phyWeightKg  = gramsToKg(order.package.weightGrams);
    const volWeightKg  = dims
      ? parseFloat(((dims.length ?? 0) * (dims.width ?? 0) * (dims.height ?? 0) / 5000).toFixed(3))
      : phyWeightKg;
    const billable = parseFloat(Math.max(phyWeightKg, volWeightKg).toFixed(3));

    const shipmentPayload = {
      airWayBillNO:     awb,
      orderNo:          order.orderNumber,
      orderType:        isCod ? 'COD' : 'PrePaid',
      declaredValue:    order.orderAmount ?? 0,
      collectibleAmount: isCod ? order.codAmount : 0,
      serviceType,
      pickupVendorCode: acct.pickupVendorCode || 'DEFAULT',
      pickup: {
        name:    p.companyName || 'Shipper',
        address: p.line1 + (p.line2 ? `, ${p.line2}` : ''),
        city:    p.city,
        state:   p.state,
        pincode: p.pincode,
        phone:   phoneDigits(p.phone) || '9999999999',
      },
      drop: {
        name:    r.name,
        address: ra.line1 + (ra.line2 ? `, ${ra.line2}` : ''),
        city:    ra.city,
        state:   ra.state,
        pincode: ra.pincode,
        phone:   phoneDigits(r.phone),
      },
      productDesc: order.package.description ?? order.sku ?? 'Item',
      productId:   order.sku ?? order.orderNumber, // required for RVP reverse manifest
      hsnCode:     order.hsnCode ?? '',
      quantity:    order.noOfBoxes ?? 1,
      package: {
        length:         dims?.length ?? 10,
        width:          dims?.width  ?? 10,
        height:         dims?.height ?? 10,
        phyWeight:      phyWeightKg,
        volWeight:      volWeightKg,
        billableWeight: billable,
      },
    };

    // Step 3: manifest — RVP uses reverse endpoint, others use forward
    const result = isRvp
      ? await this.client.createReverseShipment(accountCode, shipmentPayload)
      : await this.client.createForwardShipment(accountCode, shipmentPayload);

    return {
      awb:              result.awb,
      shipmentId:       null,
      courierName:      `XpressBees ${accountCode}`,
      courierKeyword:   `xpressbees_${accountCode.toLowerCase()}`,
      routeCode:        null,
      partnerCharges:   null,
    };
  }

  // ── Tracking ────────────────────────────────────────────────────────────────
  async track(awb: string): Promise<TrackingResult> {
    // The account isn't known here; the SFC login reads any AWB of the same business group.
    const log = await this.client.getShipmentAuditLog('SFC', awb);
    const returnCode = String(log.ReturnCode ?? '');
    if (returnCode !== '100' && returnCode !== '103') {   // 103 = no details for this AWB (yet)
      throw new CourierError(`XpressBees tracking: ${log.ReturnMessage ?? 'unexpected response'}`, { code: 'XB_TRACK_FAILED', httpStatus: 400, raw: log });
    }

    const rows = Array.isArray(log.ShipmentLogDetails) ? log.ShipmentLogDetails as Array<Record<string, unknown>> : [];
    const events: TrackingEvent[] = rows.map((h) => {
      const rawStatus = String(h.ShipmentStatus ?? '');
      const title = String(h.Description ?? '');
      const detail = String(h.Process ?? '');
      const datetime = String(h.ShipmentStatusDateTime ?? '');
      return {
        partnerEventId: `${rawStatus}|${datetime}`,   // XpressBees sends no event id
        rawStatus,
        mappedStatus: mapXbStatus(rawStatus, title),
        description: detail && detail !== title ? `${title}: ${detail}` : title || undefined,
        location: h.City ? String(h.City) : undefined,
        datetime,
        occurredAt: parseXbDate(datetime),
      };
    }).reverse()   // sent newest first; the stable sort keeps same-second events in order
      .sort((x, y) => (x.occurredAt?.getTime() ?? 0) - (y.occurredAt?.getTime() ?? 0));

    const current = events[events.length - 1]?.rawStatus ?? '';
    return { currentRawStatus: current, isRto: /^rt|^rao$/i.test(current), rtoAwb: null, events };
  }

  // ── Label ───────────────────────────────────────────────────────────────────
  async getLabel(_order: IOrder): Promise<string> {
    // XpressBees label generation endpoint not yet confirmed.
    throw new CourierError('Label download not yet implemented for XpressBees', { code: 'XB_NOT_IMPLEMENTED', httpStatus: 501 });
  }

  // ── Cancel ──────────────────────────────────────────────────────────────────
  async cancel(order: IOrder): Promise<void> {
    if (!order.awb) return;
    const accountCode = this.pickAccountCode(order);
    // XpressBees cancel = mark RTO with reason "Cancelled by seller"
    await this.client.markRto(accountCode, order.awb, 'Cancelled by seller');
  }

  // ── NDR ─────────────────────────────────────────────────────────────────────
  async getNdr(_awbs: string[]): Promise<NdrRecord[]> {
    // XpressBees does not expose a bulk NDR list endpoint in what we've seen.
    return [];
  }

  async reattempt(input: NdrActionInput): Promise<NdrActionResult> {
    // Reattempt = update NDR with a deferred delivery date of tomorrow
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const dd = String(tomorrow.getDate()).padStart(2, '0');
    const mm = String(tomorrow.getMonth() + 1).padStart(2, '0');
    const yyyy = tomorrow.getFullYear();
    const deferredDate = `${dd}-${mm}-${yyyy} 09:00:00`;

    try {
      await this.client.updateNdrDeferredDelivery('SFC', {
        shippingId: String(input.ndrId),
        deferredDeliveryDate: deferredDate,
        primaryCustomerMobileNumber: input.updatedMobile ?? '',
        primaryCustomerAddress: input.updatedAddressLine1,
        customerPincode: input.updatedPincode,
        comments: input.remarks ?? 'Reattempt requested',
        lastModifiedBy: input.actionBy ?? 'admin',
      });
      return { success: true, message: 'Reattempt scheduled', raw: null };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, message: msg, raw: err };
    }
  }

  async updateAddress(input: NdrActionInput): Promise<NdrActionResult> {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const dd = String(tomorrow.getDate()).padStart(2, '0');
    const mm = String(tomorrow.getMonth() + 1).padStart(2, '0');
    const yyyy = tomorrow.getFullYear();
    try {
      await this.client.updateNdrDeferredDelivery('SFC', {
        shippingId: String(input.ndrId),
        deferredDeliveryDate: `${dd}-${mm}-${yyyy} 09:00:00`,
        primaryCustomerMobileNumber: input.updatedMobile ?? '',
        primaryCustomerAddress: [input.updatedAddressLine1, input.updatedAddressLine2].filter(Boolean).join(', '),
        customerPincode: input.updatedPincode,
        comments: input.remarks ?? 'Address updated',
        lastModifiedBy: input.actionBy ?? 'admin',
      });
      return { success: true, message: 'Address update submitted', raw: null };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, message: msg, raw: err };
    }
  }

  async updateMobile(input: NdrActionInput): Promise<NdrActionResult> {
    return this.reattempt(input);
  }

  async requestRto(input: NdrActionInput): Promise<NdrActionResult> {
    try {
      await this.client.markRto('SFC', String(input.ndrId), input.remarks ?? 'RTO requested');
      return { success: true, message: 'RTO marked', raw: null };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, message: msg, raw: err };
    }
  }
}
