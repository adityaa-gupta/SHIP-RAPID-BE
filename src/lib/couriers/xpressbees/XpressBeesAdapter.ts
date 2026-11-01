import {
  CourierAdapter, CreateShipmentResult, RateOption, RateInput, TrackingResult,
  TrackingEvent, NdrRecord, NdrActionInput, NdrActionResult, CourierError,
} from '../CourierAdapter';
import { IOrder } from '../../../models/orderModel';
import { IDeliveryPartner } from '../../../models/deliveryPartnerModel';
import { decryptJson } from '../../crypto';
import { XpressBeesClient, XbAccount, XbAccountCode } from './xpressBeesClient';
import { mapXbStatus, isXbTerminal } from './xpressBeesStatusMap';

// XpressBees account → service type code for the manifest API.
// Confirmed via live probing: SD, SFC, NDD, SDD, AIR pass validation; SC/ND do not.
const ACCOUNT_SERVICE_TYPE: Record<string, string> = {
  SDD: 'SDD',
  NDD: 'NDD',
  SFC: 'SFC',
  RVP: 'RVP',
  AIR: 'AIR',
};

// XpressBees account → DeliveryType for AWB generation
const ACCOUNT_AWB_DELIVERY_TYPE: Record<string, string> = {
  SDD: 'PREPAID',
  NDD: 'PREPAID',
  SFC: 'PREPAID',
  RVP: 'PREPAID',  // reverse pickups
  AIR: 'PREPAID',
};

function phoneDigits(phone?: string | null): string {
  return String(phone ?? '').replace(/\D/g, '').slice(-10);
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
      deliveryType:  ACCOUNT_AWB_DELIVERY_TYPE[accountCode] ?? 'PREPAID',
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
    // Try SFC first (most common); current status doesn't require account-specific auth for most accounts.
    // If the account that dispatched is unknown at tracking time, SFC token works for cross-account AWBs
    // on the same business group (RUDRA VIRAAJ).
    const accountCode: XbAccountCode = 'SFC';
    const [statusRes, logRes] = await Promise.allSettled([
      this.client.getCurrentShipmentStatus(accountCode, awb),
      this.client.getShipmentAuditLog(accountCode, awb),
    ]);

    const statusData = statusRes.status === 'fulfilled' ? statusRes.value : {};
    const logData    = logRes.status === 'fulfilled'    ? logRes.value    : {};

    const currentRaw = String((statusData as Record<string, unknown>).ShipmentStatus ?? (statusData as Record<string, unknown>).Status ?? '');
    const isRto = /rto/i.test(currentRaw);

    // Build event list from audit log
    const auditList = Array.isArray((logData as Record<string, unknown>).AuditLog)
      ? (logData as Record<string, unknown>).AuditLog as Array<Record<string, unknown>>
      : [];

    const events: TrackingEvent[] = auditList.map((h, idx) => {
      const rawStatus = String(h.StatusCode ?? h.Status ?? h.ActivityCode ?? '');
      return {
        partnerEventId: String(h.AuditID ?? h.TrackingID ?? idx),
        rawStatus,
        mappedStatus: mapXbStatus(rawStatus),
        description: h.ActivityDescription ? String(h.ActivityDescription) : undefined,
        location: h.Location ?? h.City ? String(h.Location ?? h.City) : undefined,
        datetime: h.ActivityDate ? String(h.ActivityDate) : undefined,
      };
    });

    return {
      currentRawStatus: currentRaw,
      isRto,
      rtoAwb: null,
      events,
    };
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

  // ── Terminal check (for tracking sync) ──────────────────────────────────────
  isTerminal(rawStatus: string): boolean {
    return isXbTerminal(rawStatus);
  }
}
