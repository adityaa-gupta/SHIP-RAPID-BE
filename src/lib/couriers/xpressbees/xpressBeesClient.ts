import { CourierError } from '../CourierAdapter';

// XpressBees uses two auth schemes:
//   1. JWT `token` header + `versionnumber: v1`  — pincode, manifest, tracking, RTO, NDR
//   2. `XBKey` header                            — AWB generation (.svc endpoints, plain HTTP)

const URLS = {
  auth:             'https://userauthapis.xbees.in/api/auth/generateToken',
  pincode:          'https://xbmasterapi.xbees.in/expose/get/serviceabilitypincode/details',
  awbGenerate:      'http://xbclientapi.xbees.in/POSTShipmentService.svc/AWBNumberSeriesGeneration',
  awbSeries:        'http://xbclientapi.xbees.in/TrackingService.svc/GetAWBNumberGeneratedSeries',
  manifest:         'https://apishipmentmanifestation.xbees.in/shipmentmanifestation/forward',
  reverseManifest:  'https://apishipmentmanifestation.xbees.in/shipmentmanifestation/reverse',
  currentStatus:    'https://apishipmenttracking.xbees.in/GetCurrentShipmentStatus',
  auditLog:         'https://apishipmenttracking.xbees.in/GetShipmentAuditLog',
  rto:              'https://clientshipupdatesapi.xbees.in/forwardcancellation',
  ndr:              'https://clientshipupdatesapi.xbees.in/client/UpdateNDRDeferredDeliveryDate',
};

const TIMEOUT_MS = 30_000;

export interface XbAccount {
  username:        string;
  password:        string;
  secretkey:       string;
  xbKey:           string;
  businessAccount: string;
  pickupVendorCode?: string;
}

export type XbAccountCode = 'SDD' | 'SFC' | 'NDD' | 'RVP' | 'AIR';

function jwtExpiryMs(token: string): number | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    return payload.exp ? payload.exp * 1000 : null;
  } catch { return null; }
}

function nonJsonMessage(status: number): string {
  if (status === 403) return 'Request blocked (error 403). XpressBees may need to allow our server\'s IP address.';
  if (status >= 500) return `Their service is not responding properly (error ${status}). Check with them before trying again.`;
  return `Unexpected reply (code ${status}). Contact XpressBees if it keeps happening.`;
}

async function xbPost(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const started = Date.now();
  let res: Response | undefined;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch (err) {
    const e = err as Error & { cause?: { code?: string; message?: string } };
    const cause = e.cause ? ` (${e.cause.code ?? e.cause.message})` : '';
    const msg = e.name === 'AbortError' ? `timeout after ${TIMEOUT_MS}ms` : `network error${cause}`;
    throw new CourierError(msg, { code: 'XB_NETWORK', retryable: true });
  } finally {
    clearTimeout(timer);
    console.log(`[xb] POST ${url.replace(/https?:\/\/[^/]+/, '')} → ${res?.status ?? 'ERR'} (${Date.now() - started}ms)`);
  }
  const text = await res.text();
  let json: Record<string, unknown>;
  try { json = JSON.parse(text); } catch {
    // Usually an HTML error page. Keep it in the log; admins see a plain sentence.
    console.error(`[xb] HTTP ${res.status}, non-JSON: ${text.slice(0, 200)}`);
    throw new CourierError(nonJsonMessage(res.status), { code: `XB_HTTP_${res.status}`, httpStatus: res.status, raw: text.slice(0, 500) });
  }
  return json;
}

export class XpressBeesClient {
  private tokens = new Map<string, { token: string; expiresAt: number }>();
  private accounts: Map<string, XbAccount>;

  constructor(accounts: Partial<Record<XbAccountCode, XbAccount>>) {
    this.accounts = new Map(Object.entries(accounts) as [string, XbAccount][]);
  }

  private getAccount(code: string): XbAccount {
    const acct = this.accounts.get(code.toUpperCase());
    if (!acct) {
      throw new CourierError(`XpressBees account '${code}' not configured`, { code: 'XB_NO_ACCOUNT' });
    }
    return acct;
  }

  async getToken(code: string, force = false): Promise<string> {
    const key = code.toUpperCase();
    const cached = this.tokens.get(key);
    if (!force && cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

    const { username, password, secretkey } = this.getAccount(key);
    const json = await xbPost(URLS.auth, {}, { username, password, secretkey }) as Record<string, unknown>;
    if (!json.token) {
      throw new CourierError(String(json.error ?? JSON.stringify(json).slice(0, 200)), { code: 'XB_AUTH_FAILED', httpStatus: 401, raw: json });
    }
    const token = String(json.token);
    const expiresAt = jwtExpiryMs(token) ?? Date.now() + 30 * 60_000;
    this.tokens.set(key, { token, expiresAt });
    return token;
  }

  // Calls with JWT token header; refreshes once on token-expired response.
  private async tokenPost(code: string, url: string, body: unknown): Promise<Record<string, unknown>> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.getToken(code, attempt > 0);
      const json = await xbPost(url, { token, versionnumber: 'v1' }, body) as Record<string, unknown>;
      const rc = String(json.ReturnCode ?? json.code ?? '');
      const isExpired = rc === '101' && /token/i.test(String(json.ReturnMessage ?? json.error ?? ''));
      if (isExpired && attempt === 0) continue;
      return json;
    }
    throw new CourierError('XpressBees token refresh loop failed', { code: 'XB_AUTH_FAILED' });
  }

  private assertOk(json: Record<string, unknown>, label: string): Record<string, unknown> {
    const rc = String(json.ReturnCode ?? json.code ?? '');
    if (rc !== '100') {
      throw new CourierError(
        `${label}: ${json.ReturnMessage ?? json.error ?? JSON.stringify(json).slice(0, 200)}`,
        { code: `XB_${label.toUpperCase()}_FAILED`, httpStatus: 400, raw: json },
      );
    }
    return json;
  }

  // Returns all serviceable pincodes for the account's service config.
  async checkPincodeServiceability(code: string, opts?: { businessUnit?: string; businessFlow?: string; businessService?: string }): Promise<unknown[]> {
    const json = await this.tokenPost(code, URLS.pincode, {
      BusinessUnit: opts?.businessUnit ?? 'eComm',
      BusinessFlow:  opts?.businessFlow  ?? 'Forward',
      BusinessService: opts?.businessService ?? 'Delivery',
    });
    this.assertOk(json, 'pincode');
    return (json.ServicablePincodeDetails ?? json.ServiceablePincodeDetails ?? []) as unknown[];
  }

  // Step 1 of AWB flow: request a batch — returns batchId.
  async generateAwbBatch(code: string, opts?: { businessUnit?: string; serviceType?: string; deliveryType?: string }): Promise<string> {
    const { xbKey } = this.getAccount(code.toUpperCase());
    const json = await xbPost(URLS.awbGenerate, { XBKey: xbKey }, {
      BusinessUnit:  opts?.businessUnit  ?? 'ECOM',
      ServiceType:   opts?.serviceType   ?? 'FORWARD',
      DeliveryType:  opts?.deliveryType  ?? 'PREPAID',
    }) as Record<string, unknown>;
    this.assertOk(json, 'awbGenerate');
    if (!json.BatchID) {
      throw new CourierError(`awbGenerate: no BatchID in response`, { code: 'XB_NO_BATCH', raw: json });
    }
    return String(json.BatchID);
  }

  // Step 2: fetch AWBs from the batch.
  async getAwbSeries(code: string, batchId: string, opts?: { businessUnit?: string; serviceType?: string; deliveryType?: string }): Promise<string[]> {
    const { xbKey } = this.getAccount(code.toUpperCase());
    const json = await xbPost(URLS.awbSeries, { XBKey: xbKey }, {
      BusinessUnit: opts?.businessUnit  ?? 'ECOM',
      ServiceType:  opts?.serviceType   ?? 'FORWARD',
      DeliveryType: opts?.deliveryType  ?? 'PREPAID',
      BatchID: batchId,
    }) as Record<string, unknown>;
    this.assertOk(json, 'awbSeries');

    const list = json.AWBNoSeries ?? json.AWBNumberSeries ?? json.AWBNumbers ?? json.AWBList ?? json.Series;
    let awbs: string[] = Array.isArray(list)
      ? list.map((x: unknown) => typeof x === 'object' && x !== null
          ? String((x as Record<string, unknown>).AWBNo ?? (x as Record<string, unknown>).AWBNumber ?? Object.values(x as Record<string, unknown>)[0])
          : String(x))
      : [];
    // Fallback: scan all numeric sequences in the response
    if (!awbs.length) awbs = JSON.stringify(json).match(/\b\d{10,16}\b/g) ?? [];
    awbs = [...new Set(awbs.map(String))];
    if (!awbs.length) {
      throw new CourierError(`awbSeries: no AWBs found in response`, { code: 'XB_NO_AWB', raw: json });
    }
    return awbs;
  }

  // Creates a forward shipment. The AWB must be pre-generated.
  async createForwardShipment(code: string, order: XbShipmentInput): Promise<{ awb: string; raw: Record<string, unknown> }> {
    const { businessAccount } = this.getAccount(code.toUpperCase());
    if (!order.airWayBillNO) {
      throw new CourierError('createForwardShipment: airWayBillNO required', { code: 'XB_NO_AWB' });
    }
    const addr = (p: XbParty) => [{ Address: p.address, City: p.city, EmailID: p.email ?? '', Name: p.name, PinCode: String(p.pincode), State: p.state, Type: 'Primary' }];
    const contact = (p: XbParty) => [{ PhoneNo: String(p.phone), Type: 'Primary', VirtualNumber: null }];
    const geo = { IsGenSecurityCode: null, SecurityCode: null, IsGeoFencingEnabled: false, Latitude: '', Longitude: '', ServiceRadius: '' };
    const rto = order.rto ?? order.pickup;
    const isCod = /cod/i.test(order.orderType ?? '');
    const declared = String(order.declaredValue);
    const pkg = order.package;

    const today = new Date();
    const dd = String(today.getDate()).padStart(2, '0');
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const yyyy = today.getFullYear();

    const body = {
      AirWayBillNO: String(order.airWayBillNO),
      BusinessAccountName: businessAccount,
      OrderNo: order.orderNo,
      SubOrderNo: order.subOrderNo ?? `${order.orderNo}-1`,
      OrderType: isCod ? 'COD' : 'PrePaid',
      CollectibleAmount: String(isCod ? (order.collectibleAmount ?? order.declaredValue) : 0),
      DeclaredValue: declared,
      PickupType: order.pickupType ?? 'Vendor',
      Quantity: String(order.quantity ?? 1),
      ServiceType: order.serviceType ?? 'SC',
      DropDetails: { Addresses: addr(order.drop), ContactDetails: contact(order.drop), ...geo },
      PickupDetails: { Addresses: addr(order.pickup), ContactDetails: contact(order.pickup), PickupVendorCode: order.pickupVendorCode ?? '', ...geo },
      RTODetails: { Addresses: addr(rto), ContactDetails: contact(rto) },
      Instruction: '',
      CustomerPromiseDate: null,
      IsCommercialProperty: null,
      IsDGShipmentType: null,
      IsOpenDelivery: null,
      IsSameDayDelivery: order.orderType === 'SDD' ? 'true' : null,
      ManifestID: order.manifestId ?? order.orderNo,
      MultiShipmentGroupID: null,
      SenderName: null,
      IsEssential: 'false',
      IsSecondaryPacking: 'false',
      PackageDetails: {
        Dimensions: { Height: String(pkg.height), Length: String(pkg.length), Width: String(pkg.width) },
        Weight: { BillableWeight: String(pkg.billableWeight), PhyWeight: String(pkg.phyWeight), VolWeight: String(pkg.volWeight) },
      },
      GSTMultiSellerInfo: [{
        BuyerGSTRegNumber: '',
        EBNExpiryDate: null,
        EWayBillSrcNumber: '',
        InvoiceDate: `${dd}-${mm}-${yyyy}`,
        InvoiceNumber: `INV-${order.orderNo}`,
        InvoiceValue: Number(declared),
        IsSellerRegUnderGST: 'no',
        ProductUniqueID: null,
        SellerAddress: order.pickup.address,
        SellerGSTRegNumber: '',
        SellerName: order.pickup.name,
        SellerPincode: String(order.pickup.pincode),
        SupplySellerStatePlace: order.pickup.state,
        HSNDetails: [{
          ProductCategory: 'General',
          ProductDesc: order.productDesc ?? 'Item',
          CGSTAmount: '0', Discount: null, GSTTAXRateIGSTN: '0',
          GSTTaxRateCGSTN: '0', GSTTaxRateSGSTN: '0', GSTTaxTotal: '0',
          HSNCode: order.hsnCode ?? '',
          IGSTAmount: '0',
          ProductQuantity: String(order.quantity ?? 1),
          SGSTAmount: '0',
          TaxableValue: Number(declared),
        }],
      }],
    };

    const json = await this.tokenPost(code, URLS.manifest, body);
    this.assertOk(json, 'manifest');
    if (/already exists/i.test(String(json.ReturnMessage ?? ''))) {
      throw new CourierError(`manifest: duplicate AWB (${json.ReturnMessage})`, { code: 'XB_DUPLICATE', raw: json });
    }
    return { awb: String(json.AWBNo ?? order.airWayBillNO), raw: json };
  }

  // Reverse pickup manifest (RVP account). Same payload as forward + ProductID field.
  async createReverseShipment(code: string, order: XbShipmentInput): Promise<{ awb: string; raw: Record<string, unknown> }> {
    const { businessAccount } = this.getAccount(code.toUpperCase());
    if (!order.airWayBillNO) throw new CourierError('createReverseShipment: airWayBillNO required', { code: 'XB_NO_AWB' });
    const addr = (p: XbParty) => [{ Address: p.address, City: p.city, EmailID: p.email ?? '', Name: p.name, PinCode: String(p.pincode), State: p.state, Type: 'Primary' }];
    const contact = (p: XbParty) => [{ PhoneNo: String(p.phone), Type: 'Primary', VirtualNumber: null }];
    const geo = { IsGenSecurityCode: null, SecurityCode: null, IsGeoFencingEnabled: false, Latitude: '', Longitude: '', ServiceRadius: '' };
    const rto = order.rto ?? order.drop;
    const isCod = /cod/i.test(order.orderType ?? '');
    const declared = String(order.declaredValue);
    const pkg = order.package;

    const today = new Date();
    const dd = String(today.getDate()).padStart(2, '0');
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const yyyy = today.getFullYear();

    const body = {
      AirWayBillNO: String(order.airWayBillNO),
      BusinessAccountName: businessAccount,
      ProductID: order.productId ?? order.orderNo,
      OrderNo: order.orderNo,
      SubOrderNo: order.subOrderNo ?? `${order.orderNo}-1`,
      OrderType: isCod ? 'COD' : 'PrePaid',
      CollectibleAmount: String(isCod ? (order.collectibleAmount ?? order.declaredValue) : 0),
      DeclaredValue: declared,
      PickupType: order.pickupType ?? 'Vendor',
      Quantity: String(order.quantity ?? 1),
      ServiceType: order.serviceType ?? 'SFC',
      // For reverse: DropDetails = warehouse (destination), PickupDetails = customer (source)
      DropDetails:   { Addresses: addr(order.drop),    ContactDetails: contact(order.drop),    ...geo },
      PickupDetails: { Addresses: addr(order.pickup),  ContactDetails: contact(order.pickup),  PickupVendorCode: order.pickupVendorCode ?? 'DEFAULT', ...geo },
      RTODetails:    { Addresses: addr(rto),            ContactDetails: contact(rto) },
      Instruction: '', CustomerPromiseDate: null, IsCommercialProperty: null, IsDGShipmentType: null, IsOpenDelivery: null, IsSameDayDelivery: null,
      ManifestID: order.manifestId ?? order.orderNo, MultiShipmentGroupID: null, SenderName: null, IsEssential: 'false', IsSecondaryPacking: 'false',
      PackageDetails: { Dimensions: { Height: String(pkg.height), Length: String(pkg.length), Width: String(pkg.width) }, Weight: { BillableWeight: String(pkg.billableWeight), PhyWeight: String(pkg.phyWeight), VolWeight: String(pkg.volWeight) } },
      GSTMultiSellerInfo: [{
        BuyerGSTRegNumber: '', EBNExpiryDate: null, EWayBillSrcNumber: '', InvoiceDate: `${dd}-${mm}-${yyyy}`,
        InvoiceNumber: `INV-${order.orderNo}`, InvoiceValue: Number(declared), IsSellerRegUnderGST: 'no',
        ProductUniqueID: null, SellerAddress: order.drop.address, SellerGSTRegNumber: '',
        SellerName: order.drop.name, SellerPincode: String(order.drop.pincode), SupplySellerStatePlace: order.drop.state,
        HSNDetails: [{ ProductCategory: 'General', ProductDesc: order.productDesc ?? 'Return Item', CGSTAmount: '0', Discount: null, GSTTAXRateIGSTN: '0', GSTTaxRateCGSTN: '0', GSTTaxRateSGSTN: '0', GSTTaxTotal: '0', HSNCode: order.hsnCode ?? '', IGSTAmount: '0', ProductQuantity: String(order.quantity ?? 1), SGSTAmount: '0', TaxableValue: Number(declared) }],
      }],
    };

    const json = await this.tokenPost(code, URLS.reverseManifest, body);
    this.assertOk(json, 'reverseManifest');
    if (/already exists/i.test(String(json.ReturnMessage ?? ''))) {
      throw new CourierError(`reverseManifest: duplicate AWB (${json.ReturnMessage})`, { code: 'XB_DUPLICATE', raw: json });
    }
    return { awb: String(json.AWBNo ?? order.airWayBillNO), raw: json };
  }

  async getCurrentShipmentStatus(code: string, awb: string): Promise<Record<string, unknown>> {
    return this.tokenPost(code, URLS.currentStatus, { AWBNumber: String(awb) });
  }

  async getShipmentAuditLog(code: string, awb: string): Promise<Record<string, unknown>> {
    return this.tokenPost(code, URLS.auditLog, { AWBNumber: String(awb) });
  }

  async markRto(code: string, shippingId: string, reason: string): Promise<Record<string, unknown>> {
    const json = await this.tokenPost(code, URLS.rto, { ShippingID: String(shippingId), CancellationReason: reason });
    return this.assertOk(json, 'markRto');
  }

  async updateNdrDeferredDelivery(code: string, p: {
    shippingId: string; deferredDeliveryDate: string; primaryCustomerMobileNumber: string;
    primaryCustomerAddress?: string; customerPincode?: string; comments?: string; lastModifiedBy?: string;
  }): Promise<Record<string, unknown>> {
    const json = await this.tokenPost(code, URLS.ndr, {
      ShippingID: String(p.shippingId),
      DeferredDeliveryDate: p.deferredDeliveryDate,
      PrimaryCustomerMobileNumber: p.primaryCustomerMobileNumber,
      PrimaryCustomerAddress: p.primaryCustomerAddress ?? '',
      CustomerPincode: String(p.customerPincode ?? ''),
      Comments: p.comments ?? '',
      LastModifiedBy: p.lastModifiedBy ?? 'system',
    });
    return this.assertOk(json, 'updateNdr');
  }
}

export interface XbParty {
  name: string;
  address: string;
  city: string;
  state: string;
  pincode: string | number;
  phone: string | number;
  email?: string;
}

export interface XbShipmentInput {
  airWayBillNO:      string;
  orderNo:           string;
  subOrderNo?:       string;
  orderType?:        string; // 'COD' | 'PrePaid' | 'SDD' etc
  declaredValue:     number;
  collectibleAmount?: number;
  pickup:            XbParty;
  drop:              XbParty;
  rto?:              XbParty;
  pickupVendorCode?: string;
  pickupType?:       string;
  serviceType?:      string; // 'SC' | 'SD' | 'ND' | 'AIR'
  manifestId?:       string;
  quantity?:         number;
  productDesc?:      string;
  hsnCode?:          string;
  productId?:        string; // required for RVP reverse manifest
  package: {
    length:         number;
    width:          number;
    height:         number;
    phyWeight:      number; // kg
    volWeight:      number; // kg
    billableWeight: number; // kg
  };
}
