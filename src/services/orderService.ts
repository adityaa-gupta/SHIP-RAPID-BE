import mongoose from 'mongoose';
import { Order, IOrder } from '../models/orderModel';
import { OrderTracking } from '../models/orderTrackingModel';
import { User } from '../models/userModel';
import { enqueueDispatch } from '../lib/queue';
import { RateCard, IRateCard } from '../models/rateCardModel';
import { InternationalRateCard } from '../models/internationalRateCardModel';
import { DeliveryTypePincode } from '../models/deliveryTypePincodeModel';
import { AuditLog } from '../models/auditLogModel';
import { AppError } from '../lib/AppError';
import { ROLES } from '../constants/roles';
import { toCsv } from '../lib/csvHelper';
import { CreateOrderInput, AdminCreateOrderInput, BulkOrderRow, BulkStatusRow } from '../validators/orderValidator';
import { calculateFreight, FreightInput } from '../lib/freightCalculator';
import { type DeliveryType } from '../constants/deliveryTypes';
import { ORDER_STATUS, TRACKING_SOURCE, OrderStatus, TrackingSource } from '../constants/order';
import { AUDIT_ACTIONS } from '../constants/auditActions';
import { DOCUMENT_TYPES, DocumentType } from '../constants/internationalShipment';
import { missingDocuments, requiredDocumentsFor } from '../lib/internationalDocuments';
import { uploadToPath, deleteFile } from '../lib/storage';
import { InternationalOrderInput, AdminInternationalOrderInput } from '../validators/orderValidator';
import orderTrackingService from './orderTrackingService';

const INTERNATIONAL_DOC_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

async function getRateCardForClient(clientId: string, orderType: DeliveryType): Promise<IRateCard | null> {
  const user = await User.findById(clientId).select('rateCardAssignments');
  const assignments = (user?.rateCardAssignments ?? {}) as Record<string, unknown>;
  const assignedId = assignments[orderType];
  if (assignedId) {
    const specific = await RateCard.findOne({ _id: assignedId, isActive: true, deletedAt: null });
    if (specific) return specific;
  }
  // Fall back to the explicitly seeded default card for this delivery type
  return RateCard.findOne({ rateCardType: orderType, isDefault: true, isActive: true, deletedAt: null });
}

const generateOrderNumber = async (): Promise<string> => {
  const count = await Order.countDocuments();
  return `SHL-${String(count + 1).padStart(5, '0')}`;
};

export interface BulkCreatedEntry {
  row:               number;
  orderNumber:       string;
  recipientName:     string;
  deliveryPincode:   string;
  deliveryCity:      string;
  deliveryState:     string;
  deliveryType:      string;
  paymentMode:       string;
  codAmount:         number;
  weightGrams:       number;
  originZone:        string | null;
  destZone:          string | null;
  estimatedFreight:  number | null;
}

// ── Pincode serviceability validation ────────────────────────────────────────

type PincodeRecord = { serviceability?: string; prepaid?: boolean; cod?: boolean } | null;

function checkPincodeRules(
  deliveryTypeKey: string,
  pickupPincode:   string,
  pickupRec:       PincodeRecord,
  deliveryPincode: string,
  deliveryRec:     PincodeRecord,
  paymentMode:     'prepaid' | 'cod',
  codAmount:       number,
): string | null {
  if (paymentMode === 'cod' && codAmount <= 0) {
    return 'COD amount must be greater than 0 for COD orders';
  }
  if (!pickupRec) {
    return `Pickup pincode ${pickupPincode} is not serviceable for ${deliveryTypeKey.toUpperCase()}`;
  }
  if (pickupRec.serviceability === 'LM Only') {
    return `Pickup pincode ${pickupPincode} is not available for pickup (LM Only zone)`;
  }
  if (!deliveryRec) {
    return `Delivery pincode ${deliveryPincode} is not serviceable for ${deliveryTypeKey.toUpperCase()}`;
  }
  if (deliveryRec.serviceability === 'FM Only') {
    return `Delivery pincode ${deliveryPincode} is not available for delivery (FM Only zone)`;
  }
  if (paymentMode === 'prepaid' && deliveryRec.prepaid === false) {
    return `Prepaid is not available at delivery pincode ${deliveryPincode}`;
  }
  if (paymentMode === 'cod' && deliveryRec.cod === false) {
    return `COD is not available at delivery pincode ${deliveryPincode}`;
  }
  return null;
}

async function fetchPincode(
  cache: Map<string, PincodeRecord>,
  deliveryTypeKey: string,
  pincode: string,
): Promise<PincodeRecord> {
  const key = `${deliveryTypeKey}:${pincode}`;
  if (cache.has(key)) return cache.get(key)!;
  const rec = await DeliveryTypePincode.findOne({
    deliveryTypeKey, pincode, isActive: true, deletedAt: null,
  }).select('serviceability prepaid cod').lean() as PincodeRecord;
  cache.set(key, rec);
  return rec;
}

// ─────────────────────────────────────────────────────────────────────────────

function toBulkEntry(row: number, order: IOrder, sourceRow: BulkOrderRow): BulkCreatedEntry {
  return {
    row,
    orderNumber:      order.orderNumber,
    recipientName:    sourceRow.recipient_name,
    deliveryPincode:  sourceRow.pincode,
    deliveryCity:     sourceRow.city,
    deliveryState:    sourceRow.state,
    deliveryType:     order.orderType,
    paymentMode:      order.paymentMode,
    codAmount:        order.codAmount ?? 0,
    weightGrams:      sourceRow.weight_grams,
    originZone:       order.originZone ?? null,
    destZone:         order.destZone ?? null,
    estimatedFreight: order.estimatedFreight ?? null,
  };
}

function maskAadhaar(aadhaar: string): string {
  if (!aadhaar || aadhaar.length < 4) return 'XXXX XXXX XXXX';
  return `XXXX XXXX ${aadhaar.slice(-4)}`;
}

// What the courier charges us, and dispatch problems. Never send these to end-clients.
const adminOnlyFields = (order: IOrder) => ({
  partnerCharges:      order.partnerCharges ?? null,
  dispatchError:       order.dispatchError ?? null,
  leftoverBoxdOrderId: order.leftoverBoxdOrderId ?? null,
});

const toPublicOrder = (order: IOrder, opts: { unmaskAadhaar?: boolean; forAdmin?: boolean } = {}) => ({
  id:            String(order._id),
  orderNumber:   order.orderNumber,
  orderType:     order.orderType,
  status:        order.status,
  paymentMode:   order.paymentMode,
  orderAmount:   order.orderAmount,
  codAmount:     order.codAmount,
  pickup:        order.pickup,
  recipient:     order.recipient,
  package:       order.package,
  sku:           order.sku,
  channelName:   order.channelName,
  shipmentType:  order.shipmentType,
  noOfBoxes:     order.noOfBoxes,
  productValue:  order.productValue,
  hsnCode:       order.hsnCode,
  productCategory: order.productCategory,
  unitOfProduct: order.unitOfProduct,
  csbType:       order.csbType,
  commercialShipment: order.commercialShipment,
  estimatedFreight: order.estimatedFreight,
  originZone:       order.originZone,
  destZone:         order.destZone,
  selectedRateCardId: order.selectedRateCardId ? String(order.selectedRateCardId) : null,
  selectedPartner:    order.selectedPartner ?? null,
  selectedProduct:    order.selectedProduct ?? null,
  placedByAdmin:    order.placedByAdmin,
  notes:            order.notes,
  createdAt:        order.createdAt,

  // Populated client field (present when endClientId was populated)
  clientDeliveryType: (() => {
    const c = order.endClientId as unknown as { deliveryType?: string } | null;
    return c?.deliveryType ?? null;
  })(),

  // Dispatch / courier fields
  awb:                   order.awb ?? null,
  partnerOrderId:        order.partnerOrderId ?? null,
  partnerShipmentId:     order.partnerShipmentId ?? null,
  partnerCourierName:    order.partnerCourierName ?? null,
  partnerCourierKeyword: order.partnerCourierKeyword ?? null,
  routeCode:             order.routeCode ?? null,
  ...(opts.forAdmin ? adminOnlyFields(order) : {}),

  // International fields — null for domestic orders
  internationalSubtype: order.internationalSubtype ?? null,
  shipper: order.shipper
    ? { aadhaarNumber: opts.unmaskAadhaar ? order.shipper.aadhaarNumber : maskAadhaar(order.shipper.aadhaarNumber) }
    : null,
  consignee:         order.consignee ?? null,
  lineItems:         order.lineItems ?? [],
  invoice:           order.invoice ?? null,
  hasDangerousGoods: order.hasDangerousGoods ?? false,
  documents:         order.documents ?? [],
});

class OrderService {
  /**
   * Append the system-generated 'created' event to the tracking timeline.
   * Called immediately after Order.create in every creation flow.
   */
  private async bootstrapTracking(orderId: mongoose.Types.ObjectId): Promise<void> {
    await orderTrackingService.recordEvent({
      orderId,
      status: ORDER_STATUS.NEW_ORDER,
      source: TRACKING_SOURCE.SYSTEM,
    });
  }

  async createOrder(endClientId: string, data: CreateOrderInput) {
    const pincodeCache = new Map<string, PincodeRecord>();
    const [pickupRec, deliveryRec] = await Promise.all([
      fetchPincode(pincodeCache, data.orderType, data.pickup.pincode),
      fetchPincode(pincodeCache, data.orderType, data.recipient.address.pincode),
    ]);
    const pincodeError = checkPincodeRules(
      data.orderType,
      data.pickup.pincode,  pickupRec,
      data.recipient.address.pincode, deliveryRec,
      data.paymentMode, data.codAmount ?? 0,
    );
    if (pincodeError) throw AppError.badRequest(pincodeError);

    const orderNumber = await generateOrderNumber();

    let estimatedFreight: number | null = null;
    let originZone: string | null = null;
    let destZone: string | null = null;

    const rateCard = await getRateCardForClient(endClientId, data.orderType);
    if (rateCard) {
      const freight = calculateFreight({
        pickupPincode:   data.pickup.pincode,
        deliveryPincode: data.recipient.address.pincode,
        weightGrams:     data.package.weightGrams,
        lengthCm:        data.package.dimensions?.length ?? undefined,
        widthCm:         data.package.dimensions?.width ?? undefined,
        heightCm:        data.package.dimensions?.height ?? undefined,
        orderAmount:     data.orderAmount,
        paymentMode:     data.paymentMode,
        codAmount:       data.codAmount ?? 0,
        shipmentType:    data.shipmentType ?? 'forward',
        qcRequired:      data.qcRequired ?? false,
        deliveryCity:    data.recipient.address.city,
        deliveryState:   data.recipient.address.state,
      }, rateCard);
      estimatedFreight = freight.total;
      originZone       = freight.originZone;
      destZone         = freight.destZone;
    }

    const order = await Order.create({
      orderNumber,
      endClientId:        new mongoose.Types.ObjectId(endClientId),
      orderType:          data.orderType,
      paymentMode:        data.paymentMode,
      orderAmount:        data.orderAmount,
      codAmount:          data.paymentMode === 'cod' ? (data.codAmount ?? 0) : 0,
      pickup:             data.pickup,
      recipient:          data.recipient,
      package:            data.package,
      sku:                data.sku ?? null,
      channelName:        data.channelName ?? null,
      shipmentType:       data.shipmentType ?? 'forward',
      qcRequired:         data.qcRequired ?? false,
      noOfBoxes:          data.noOfBoxes ?? 1,
      productValue:    data.orderAmount,
      hsnCode:         data.hsnCode ?? null,
      productCategory: data.productCategory ?? null,
      unitOfProduct:   data.unitOfProduct ?? null,
      csbType:         data.csbType ?? null,
      estimatedFreight,
      originZone,
      destZone,
      placedByAdmin:   false,
    });
    await this.bootstrapTracking(order._id as mongoose.Types.ObjectId);
    if (order.orderType === 'b2c') {
      const client = await User.findById(endClientId).select('deliveryType');
      if (client?.deliveryType === 'auto') await enqueueDispatch(String(order._id));
    }
    return toPublicOrder(order);
  }

  async createOrderForClient(adminId: string, data: AdminCreateOrderInput) {
    const client = await User.findOne({
      _id: data.endClientId,
      role: ROLES.END_CLIENT,
      deletedAt: null,
    });
    if (!client) throw AppError.notFound('Client');

    const pincodeCache = new Map<string, PincodeRecord>();
    const [pickupRec, deliveryRec] = await Promise.all([
      fetchPincode(pincodeCache, data.orderType, data.pickup.pincode),
      fetchPincode(pincodeCache, data.orderType, data.recipient.address.pincode),
    ]);
    const pincodeError = checkPincodeRules(
      data.orderType,
      data.pickup.pincode,  pickupRec,
      data.recipient.address.pincode, deliveryRec,
      data.paymentMode, data.codAmount ?? 0,
    );
    if (pincodeError) throw AppError.badRequest(pincodeError);

    const orderNumber = await generateOrderNumber();

    let estimatedFreight: number | null = null;
    let originZone: string | null = null;
    let destZone: string | null = null;

    const rateCard = await getRateCardForClient(data.endClientId, data.orderType);
    if (rateCard) {
      const freight = calculateFreight({
        pickupPincode:   data.pickup.pincode,
        deliveryPincode: data.recipient.address.pincode,
        weightGrams:     data.package.weightGrams,
        lengthCm:        data.package.dimensions?.length ?? undefined,
        widthCm:         data.package.dimensions?.width ?? undefined,
        heightCm:        data.package.dimensions?.height ?? undefined,
        orderAmount:     data.orderAmount,
        paymentMode:     data.paymentMode,
        codAmount:       data.codAmount ?? 0,
        shipmentType:    data.shipmentType ?? 'forward',
        qcRequired:      data.qcRequired ?? false,
        deliveryCity:    data.recipient.address.city,
        deliveryState:   data.recipient.address.state,
      }, rateCard);
      estimatedFreight = freight.total;
      originZone       = freight.originZone;
      destZone         = freight.destZone;
    }

    const order = await Order.create({
      orderNumber,
      endClientId:        new mongoose.Types.ObjectId(data.endClientId),
      orderType:          data.orderType,
      paymentMode:        data.paymentMode,
      orderAmount:        data.orderAmount,
      codAmount:          data.paymentMode === 'cod' ? (data.codAmount ?? 0) : 0,
      pickup:             data.pickup,
      recipient:          data.recipient,
      package:            data.package,
      sku:                data.sku ?? null,
      channelName:        data.channelName ?? null,
      shipmentType:       data.shipmentType ?? 'forward',
      qcRequired:         data.qcRequired ?? false,
      noOfBoxes:          data.noOfBoxes ?? 1,
      productValue:    data.orderAmount,
      hsnCode:         data.hsnCode ?? null,
      productCategory: data.productCategory ?? null,
      unitOfProduct:   data.unitOfProduct ?? null,
      csbType:         data.csbType ?? null,
      estimatedFreight,
      originZone,
      destZone,
      placedByAdmin:   true,
      placedBy:        new mongoose.Types.ObjectId(adminId),
    });
    await this.bootstrapTracking(order._id as mongoose.Types.ObjectId);
    if (order.orderType === 'b2c' && client.deliveryType === 'auto') await enqueueDispatch(String(order._id));
    return toPublicOrder(order);
  }

  async listClientOrders(
    endClientId: string,
    query: Record<string, string>,
  ) {
    const page  = Math.max(1, parseInt(query.page  ?? '1',  10));
    const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? '20', 10)));
    const skip  = (page - 1) * limit;
    const sortDir = query.sort === 'asc' ? 1 : -1;

    const filter: Record<string, unknown> = {
      endClientId: new mongoose.Types.ObjectId(endClientId),
      deletedAt: null,
    };
    if (query.status) filter.status = query.status;
    if (query.paymentMode) {
      const modes = query.paymentMode.split(',').filter(Boolean);
      if (modes.length === 1) filter.paymentMode = modes[0];
      else if (modes.length > 1) filter.paymentMode = { $in: modes };
    }
    if (query.source) {
      const sources = query.source.split(',').filter(Boolean);
      if (sources.length === 1) {
        if (sources[0] === 'admin')  filter.placedByAdmin = true;
        if (sources[0] === 'client') filter.placedByAdmin = false;
      }
    }

    const amountFilter: Record<string, number> = {};
    if (query.minAmount) amountFilter.$gte = Number(query.minAmount);
    if (query.maxAmount) amountFilter.$lte = Number(query.maxAmount);
    if (Object.keys(amountFilter).length) filter.orderAmount = amountFilter;

    const dateFilter: Record<string, Date> = {};
    if (query.fromDate) dateFilter.$gte = new Date(query.fromDate);
    if (query.toDate) { const d = new Date(query.toDate); d.setHours(23, 59, 59, 999); dateFilter.$lte = d; }
    if (Object.keys(dateFilter).length) filter.createdAt = dateFilter;

    const [orders, total] = await Promise.all([
      Order.find(filter).sort({ createdAt: sortDir }).skip(skip).limit(limit),
      Order.countDocuments(filter),
    ]);

    return {
      data: orders.map((o) => toPublicOrder(o)),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async listAllOrders(query: Record<string, string>) {
    const page  = Math.max(1, parseInt(query.page  ?? '1',  10));
    const limit = Math.min(100, Math.max(1, parseInt(query.limit ?? '20', 10)));
    const skip  = (page - 1) * limit;
    const sortDir = query.sort === 'asc' ? 1 : -1;

    const filter: Record<string, unknown> = { deletedAt: null };
    if (query.status)      filter.status      = query.status;
    if (query.paymentMode) {
      const modes = query.paymentMode.split(',').filter(Boolean);
      if (modes.length === 1) filter.paymentMode = modes[0];
      else if (modes.length > 1) filter.paymentMode = { $in: modes };
    }
    if (query.endClientId) filter.endClientId = new mongoose.Types.ObjectId(query.endClientId);
    if (query.source) {
      const sources = query.source.split(',').filter(Boolean);
      if (sources.length === 1) {
        if (sources[0] === 'admin')  filter.placedByAdmin = true;
        if (sources[0] === 'client') filter.placedByAdmin = false;
      }
    }

    const amountFilter: Record<string, number> = {};
    if (query.minAmount) amountFilter.$gte = Number(query.minAmount);
    if (query.maxAmount) amountFilter.$lte = Number(query.maxAmount);
    if (Object.keys(amountFilter).length) filter.orderAmount = amountFilter;

    const dateFilter: Record<string, Date> = {};
    if (query.fromDate) dateFilter.$gte = new Date(query.fromDate);
    if (query.toDate) { const d = new Date(query.toDate); d.setHours(23, 59, 59, 999); dateFilter.$lte = d; }
    if (Object.keys(dateFilter).length) filter.createdAt = dateFilter;

    const [orders, total] = await Promise.all([
      Order.find(filter)
        .populate('endClientId', 'name email')
        .sort({ createdAt: sortDir })
        .skip(skip)
        .limit(limit),
      Order.countDocuments(filter),
    ]);

    return {
      data: orders.map((o) => ({
        ...toPublicOrder(o, { forAdmin: true }),
        client: o.endClientId as unknown as { name: string; email: string },
      })),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async exportAllOrders(query: Record<string, string>): Promise<string> {
    const filter: Record<string, unknown> = { deletedAt: null };
    if (query.status)      filter.status      = query.status;
    if (query.paymentMode) {
      const modes = query.paymentMode.split(',').filter(Boolean);
      if (modes.length === 1) filter.paymentMode = modes[0];
      else if (modes.length > 1) filter.paymentMode = { $in: modes };
    }
    if (query.endClientId) filter.endClientId = new mongoose.Types.ObjectId(query.endClientId);
    if (query.source) {
      const sources = query.source.split(',').filter(Boolean);
      if (sources.length === 1) {
        if (sources[0] === 'admin')  filter.placedByAdmin = true;
        if (sources[0] === 'client') filter.placedByAdmin = false;
      }
    }

    const amountFilter: Record<string, number> = {};
    if (query.minAmount) amountFilter.$gte = Number(query.minAmount);
    if (query.maxAmount) amountFilter.$lte = Number(query.maxAmount);
    if (Object.keys(amountFilter).length) filter.orderAmount = amountFilter;

    const dateFilter: Record<string, Date> = {};
    if (query.fromDate) dateFilter.$gte = new Date(query.fromDate);
    if (query.toDate) { const d = new Date(query.toDate); d.setHours(23, 59, 59, 999); dateFilter.$lte = d; }
    if (Object.keys(dateFilter).length) filter.createdAt = dateFilter;

    const orders = await Order.find(filter)
      .populate('endClientId', 'name email')
      .sort({ createdAt: -1 })
      .limit(10_000);

    const headers = [
      // ShipRapid generated
      'Order ID', 'SKU', 'ShipRapid AWB', 'Reference ID',
      // Courier (blanks until dispatched)
      'Domestic AWB (1st mile)',
      // Client supplied
      'Channel Name', 'Shipment Type',
      // Courier
      'Zone', 'Min TAT', 'Max TAT', 'EDD', 'Domestic Courier Partner',
      'MAWB (Int)', 'Mid-mile Courier', 'LM AWB', 'LM Courier',
      // Client / sender
      'Seller Name', 'Client Email',
      // Pickup / origin
      'Pickup Address', 'Origin Pincode', 'Origin City', 'Origin State', 'Origin Country',
      // Delivery
      'Delivery Address', 'Dest. City', 'Dest. State', 'Dest. Country', 'Dest. Pincode',
      // Consignee
      'Consignee Name', 'Consignee Phone',
      // Weights
      'Dead Weight (g)', 'No. of Boxes',
      // Amount
      'Estimated Amount',
      // Courier statuses (blank until dispatched)
      'Shipment Status Domestic', 'Shipment Status Overseas',
      'RTO Mark Date', 'RTO Delivery Date', 'Reason for RTO',
      // Dates
      'Shipment Created Date', 'Pickup Date',
      // Payment
      'Mode of Payment', 'COD Value',
      // Courier tracking
      'First Attempt Date', 'Attempt Count', 'Last Scan Date',
      'India CC', 'Overseas CC', 'LM Delivery Date',
      // Weights (warehouse)
      'Warehouse Weight', 'Warehouse DIM', 'Volumetric Weight', 'Final Weight',
      'Courier Weight', 'Billed Weight', 'Billed Amount',
      // Product
      'Product Description', 'Product Description 2', 'Product Value (₹)',
      'HSN Code', 'Product Category', 'CSB Type', 'Commercial Shipment', 'Unit of Product',
      // Meta
      'Status', 'Placed By',
    ];

    const rows = orders.map((o) => {
      const client = o.endClientId as unknown as { name?: string; email?: string };
      const pickup  = o.pickup ?? {};
      const addr    = o.recipient.address;
      return [
        o.orderNumber, o.sku ?? '', '', '',           // Order ID, SKU, AWB, Ref ID
        '',                                            // Domestic AWB
        o.channelName ?? '', o.shipmentType ?? 'forward', // Channel, Shipment type
        '', '', '', '', '', '', '', '', '',             // Zone, TATs, EDD, couriers
        client?.name ?? '', client?.email ?? '',       // Seller, email
        (pickup as Record<string,string>).line1 ?? '',
        (pickup as Record<string,string>).pincode ?? '',
        (pickup as Record<string,string>).city ?? '',
        (pickup as Record<string,string>).state ?? '',
        (pickup as Record<string,string>).country ?? 'India',
        addr.line1, addr.city, addr.state,
        addr.country ?? 'India', addr.pincode,
        o.recipient.name, o.recipient.phone,
        o.package.weightGrams, o.noOfBoxes ?? 1,
        o.orderAmount,
        '', '', '', '', '',                            // courier statuses
        o.createdAt.toISOString().slice(0, 10), '',    // Created date, pickup date
        o.paymentMode, o.codAmount,
        '', '', '', '', '', '',                        // courier tracking
        '', '', '', '', '', '', '',                    // warehouse / billing weights
        o.package.description ?? '',
        o.package.description2 ?? '',
        o.productValue ?? '',
        o.hsnCode ?? '', o.productCategory ?? '',
        o.csbType ?? '', o.commercialShipment != null ? (o.commercialShipment ? 'YES' : 'NO') : '',
        o.unitOfProduct ?? '',
        o.status, o.placedByAdmin ? 'Admin' : 'Client',
      ];
    });

    return toCsv(headers, rows);
  }

  async getOrderById(
    orderId: string,
    opts: { endClientId?: string; populateChangedBy?: boolean; unmaskAadhaar?: boolean } = {},
  ) {
    const filter: Record<string, unknown> = { _id: orderId, deletedAt: null };
    if (opts.endClientId) filter.endClientId = new mongoose.Types.ObjectId(opts.endClientId);

    const order = await Order.findOne(filter).populate('endClientId', 'name email deliveryType');
    if (!order) throw AppError.notFound('Order');

    const tracking = await orderTrackingService.listForOrder(
      order._id as mongoose.Types.ObjectId,
      { populateChangedBy: opts.populateChangedBy },
    );

    return { order: toPublicOrder(order, { unmaskAadhaar: opts.unmaskAadhaar, forAdmin: !opts.endClientId }), tracking };
  }

  /**
   * Lookup an order by its human-readable orderNumber (e.g. "SHL-00025").
   * Scoped to the requesting client — never returns another client's order.
   */
  async getOrderByNumber(orderNumber: string, endClientId: string) {
    const order = await Order.findOne({
      orderNumber: orderNumber.trim().toUpperCase(),
      endClientId: new mongoose.Types.ObjectId(endClientId),
      deletedAt:   null,
    });
    if (!order) throw AppError.notFound('Order');

    const tracking = await orderTrackingService.listForOrder(order._id as mongoose.Types.ObjectId);
    return { order: toPublicOrder(order), tracking };
  }

  /**
   * Bulk admin status update from a parsed spreadsheet. Per-row + partial success:
   * each row is applied independently through the single-writer updateOrderStatus,
   * so a bad row never blocks the good ones. `row` numbers are 1-based data rows
   * (caller adds the header offset).
   */
  async bulkUpdateOrderStatus(
    adminId: string,
    rows: { row: number; data: BulkStatusRow }[],
    // Passed in because dispatchService (which talks to couriers) already imports this service.
    cancelOrder: (orderId: string, note: string) => Promise<unknown>,
  ) {
    const updated: { row: number; orderNumber: string; status: string }[] = [];
    const failed:  { row: number; errors: string[] }[] = [];
    let skipped = 0;   // rows whose status already matches — a no-op, NOT an error

    for (const { row, data } of rows) {
      const order = await Order.findOne({ orderNumber: data.order_number.trim(), deletedAt: null });
      if (!order) {
        failed.push({ row, errors: [`Order ${data.order_number} not found`] });
        continue;
      }
      // Unchanged status is a no-op — expected when the admin re-uploads the full
      // list after editing only a few rows. Skip silently, don't fail the row.
      if (order.status === data.status) {
        skipped += 1;
        continue;
      }
      try {
        const note = data.note ?? 'Bulk status update';
        if (data.status === ORDER_STATUS.CANCELLED) {
          await cancelOrder(String(order._id), note);
        } else {
          await this.updateOrderStatus(String(order._id), data.status as OrderStatus, {
            source: TRACKING_SOURCE.ADMIN, changedBy: adminId, note,
          });
        }
        updated.push({ row, orderNumber: data.order_number, status: data.status });
      } catch (err) {
        const message = err instanceof AppError ? err.message : 'Failed to update';
        failed.push({ row, errors: [message] });
      }
    }

    return { successCount: updated.length, skippedCount: skipped, failedCount: failed.length, updated, failed };
  }

  /**
   * Record one courier event. Every event gets a timeline row, which is also how
   * the next sync knows to skip it. The status only moves when the event maps to a
   * different one and no admin has set the status since the event happened.
   * Returns true if the status changed.
   */
  async recordPartnerEvent(orderId: string, status: OrderStatus | null, ev: {
    partnerStatus: string; partnerEventId: string; note?: string; occurredAt?: Date;
  }): Promise<boolean> {
    const order = await Order.findOne({ _id: orderId, deletedAt: null }).select('status');
    if (!order) throw AppError.notFound('Order');

    const overridden = ev.occurredAt && await OrderTracking.exists({
      orderId: order._id, source: TRACKING_SOURCE.ADMIN, createdAt: { $gt: ev.occurredAt },
    });
    if (status && status !== order.status && !overridden) {
      await this.updateOrderStatus(orderId, status, { source: TRACKING_SOURCE.PARTNER_SYNC, ...ev });
      return true;
    }
    await orderTrackingService.recordEvent({
      orderId: order._id as mongoose.Types.ObjectId,
      status:  status ?? order.status,
      source:  TRACKING_SOURCE.PARTNER_SYNC,
      ...ev,
    });
    return false;
  }

  /**
   * Single entry point for any status change after creation. Idempotent: rejects
   * with CONFLICT if the new status equals the current one (so partner-sync polls
   * are safe to re-run, and admins can't waste a row on a no-op).
   * Callers: admin override controller, future partner-sync BullMQ job, webhooks.
   */
  async updateOrderStatus(
    orderId: string,
    newStatus: OrderStatus,
    opts: {
      source:          TrackingSource;
      partnerStatus?:  string;
      partnerEventId?: string;
      changedBy?:      string;
      note?:           string;
      occurredAt?:     Date;
    },
  ) {
    const order = await Order.findOne({ _id: orderId, deletedAt: null });
    if (!order) throw AppError.notFound('Order');

    if (order.status === newStatus) {
      throw AppError.conflict(`Order is already in status: ${newStatus}`);
    }

    const previousStatus = order.status;

    const tracking = await orderTrackingService.recordEvent({
      orderId:        order._id as mongoose.Types.ObjectId,
      status:         newStatus,
      source:         opts.source,
      partnerStatus:  opts.partnerStatus,
      partnerEventId: opts.partnerEventId,
      changedBy:      opts.changedBy ? new mongoose.Types.ObjectId(opts.changedBy) : null,
      note:           opts.note,
      occurredAt:     opts.occurredAt,
    });

    // Targeted update — avoids full-document re-validation via save(), which would
    // reject legacy/incomplete orders (e.g. missing pickup fields) purely for a
    // status change. status is enum-validated by the schema on $set.
    order.status = newStatus;
    await Order.updateOne({ _id: order._id }, { $set: { status: newStatus } }, { runValidators: true });

    // Audit log only for admin-initiated changes; partner_sync/webhook noise stays
    // in the OrderTracking collection.
    if (opts.source === TRACKING_SOURCE.ADMIN && opts.changedBy) {
      await AuditLog.create({
        action:      AUDIT_ACTIONS.ORDER_STATUS_UPDATED,
        performedBy: new mongoose.Types.ObjectId(opts.changedBy),
        targetId:    order._id,
        targetModel: 'Order',
        details:     { from: previousStatus, to: newStatus, note: opts.note ?? null },
      });
    }

    return { order: toPublicOrder(order, { forAdmin: true }), tracking };
  }

  // ── International booking ─────────────────────────────────────────────────

  /**
   * Recompute invoice totals from line items. Used on create — the user-supplied
   * values are advisory; the server is authoritative.
   */
  private deriveInvoiceTotals(lineItems: InternationalOrderInput['lineItems']) {
    let totalBoxes  = 0;
    let totalAmount = 0;
    const enriched  = lineItems.map((item) => {
      const productValue = item.units * item.unitPrice;
      totalBoxes  += item.noOfBoxes;
      totalAmount += productValue;
      return { ...item, productValue };
    });
    return { enrichedLineItems: enriched, totalBoxes, totalAmount };
  }

  private async createInternationalOrderCore(
    endClientId:    string,
    data:           InternationalOrderInput,
    opts:           { placedByAdmin: boolean; placedBy?: string },
  ) {
    const { enrichedLineItems, totalBoxes, totalAmount } = this.deriveInvoiceTotals(data.lineItems);

    const orderNumber = await generateOrderNumber();

    const order = await Order.create({
      orderNumber,
      endClientId:   new mongoose.Types.ObjectId(endClientId),
      orderType:     'international',
      paymentMode:   data.paymentMode,
      orderAmount:   totalAmount,
      codAmount:     data.paymentMode === 'cod' ? (data.codAmount ?? 0) : 0,

      // Domestic-shape fields kept consistent for list pages
      pickup: {
        companyName: null,
        phone:       data.shipper.mobile,
        email:       data.shipper.email,
        line1:       data.shipper.line1,
        line2:       data.shipper.line2 ?? null,
        city:        data.shipper.city,
        state:       data.shipper.state,
        pincode:     data.shipper.pincode,
        country:     data.shipper.country ?? 'India',
      },
      recipient: {
        name:  data.consignee.name,
        phone: data.consignee.mobile,
        address: {
          line1:   data.consignee.line1,
          line2:   data.consignee.line2 ?? null,
          city:    data.consignee.city,
          // State/Province is optional for international consignees, but the Order
          // schema requires a non-empty string — fall back to city, then 'N/A'.
          state:   data.consignee.state?.trim() || data.consignee.city || 'N/A',
          pincode: data.consignee.postalCode,
          country: data.consignee.countryIso2,
        },
      },
      package: {
        // Aggregated weight from line items so list pages still show something useful
        weightGrams: enrichedLineItems.reduce((sum, li) => sum + li.weightGrams, 0),
        dimensions:  null,
        description: data.invoice.description,
      },

      sku:          data.sku ?? null,
      channelName:  data.channelName ?? null,
      shipmentType: 'forward',
      noOfBoxes:    totalBoxes,

      // International-specific
      internationalSubtype: data.internationalSubtype,
      shipper:              { aadhaarNumber: data.shipper.aadhaarNumber },
      consignee: {
        name:        data.consignee.name,
        line1:       data.consignee.line1,
        line2:       data.consignee.line2 ?? null,
        city:        data.consignee.city,
        state:       data.consignee.state ?? null,
        postalCode:  data.consignee.postalCode,
        countryIso2: data.consignee.countryIso2.toUpperCase(),
        mobile:      data.consignee.mobile,
        email:       data.consignee.email,
      },
      lineItems: enrichedLineItems,
      invoice: {
        number:       data.invoice.number,
        date:         data.invoice.date,
        description:  data.invoice.description,
        totalBoxes,
        totalAmount,
        isGstInvoice: data.invoice.isGstInvoice,
        lutNumber:    data.invoice.isGstInvoice ? null : (data.invoice.lutNumber ?? null),
      },
      hasDangerousGoods: data.hasDangerousGoods,
      documents:         [],

      // Populated from the selected international rate card quote when the user
      // compares & selects a partner; null if pricing was skipped.
      estimatedFreight:   data.selectedFreightTotal ?? null,
      originZone:         null,
      destZone:           null,
      selectedRateCardId: data.selectedRateCardId ? new mongoose.Types.ObjectId(data.selectedRateCardId) : null,
      selectedPartner:    data.selectedPartner ?? null,
      selectedProduct:    data.selectedProduct ?? null,

      placedByAdmin: opts.placedByAdmin,
      placedBy:      opts.placedBy ? new mongoose.Types.ObjectId(opts.placedBy) : null,
      notes:         data.notes ?? null,
    });

    await this.bootstrapTracking(order._id as mongoose.Types.ObjectId);
    return toPublicOrder(order);
  }

  async createInternationalOrder(endClientId: string, data: InternationalOrderInput) {
    return this.createInternationalOrderCore(endClientId, data, { placedByAdmin: false });
  }

  /**
   * Bulk international upload — one row per order (single line item), created as
   * NEW_ORDER drafts (no partner/docs; those happen per-order later). Per-row
   * partial success. `rows` are pre-validated InternationalOrderInput objects.
   */
  async bulkCreateInternationalOrders(
    endClientId: string,
    rows: { row: number; data: InternationalOrderInput }[],
    opts: { placedByAdmin: boolean; placedBy?: string } = { placedByAdmin: false },
  ) {
    if (opts.placedByAdmin) {
      const client = await User.findOne({ _id: endClientId, role: ROLES.END_CLIENT, deletedAt: null });
      if (!client) throw AppError.notFound('Client');
    }

    const created: { row: number; orderNumber: string; recipientName: string; country: string }[] = [];
    const failed:  { row: number; errors: string[] }[] = [];

    for (const { row, data } of rows) {
      try {
        const order = await this.createInternationalOrderCore(endClientId, data, opts);
        created.push({
          row,
          orderNumber:   order.orderNumber,
          recipientName: data.consignee.name,
          country:       data.consignee.countryIso2,
        });
      } catch (err) {
        const message = err instanceof AppError ? err.message : 'Failed to create order';
        failed.push({ row, errors: [message] });
      }
    }

    return { successCount: created.length, failedCount: failed.length, created, failed };
  }

  async createInternationalOrderForClient(adminId: string, data: AdminInternationalOrderInput) {
    const client = await User.findOne({ _id: data.endClientId, role: ROLES.END_CLIENT, deletedAt: null });
    if (!client) throw AppError.notFound('Client');

    const { endClientId, ...rest } = data;
    const order = await this.createInternationalOrderCore(endClientId, rest, {
      placedByAdmin: true,
      placedBy:      adminId,
    });

    await AuditLog.create({
      action:      AUDIT_ACTIONS.ORDER_PLACED_FOR_CLIENT,
      performedBy: new mongoose.Types.ObjectId(adminId),
      targetId:    new mongoose.Types.ObjectId(order.id),
      targetModel: 'Order',
      details:     { orderNumber: order.orderNumber, orderType: 'international', endClientId },
    });

    return order;
  }

  /**
   * Loads an international order and verifies the caller has access.
   * Throws NOT_FOUND if missing or not owned (client) and FORBIDDEN if not international.
   */
  private async loadInternationalOrder(orderId: string, requesterId: string, scope: 'client' | 'admin') {
    const filter: Record<string, unknown> = { _id: orderId, deletedAt: null };
    if (scope === 'client') filter.endClientId = new mongoose.Types.ObjectId(requesterId);
    const order = await Order.findOne(filter);
    if (!order) throw AppError.notFound('Order');
    if (order.orderType !== 'international') {
      throw AppError.badRequest('This endpoint only accepts international orders');
    }
    return order;
  }

  async addInternationalDocument(
    orderId:     string,
    type:        DocumentType,
    file:        { buffer: Buffer; originalName: string; mimetype: string; size: number },
    requesterId: string,
    scope:       'client' | 'admin',
  ) {
    if (file.size > INTERNATIONAL_DOC_MAX_BYTES) {
      throw AppError.badRequest('File must not exceed 10 MB');
    }
    if (!/^(application\/pdf|image\/(png|jpe?g))$/.test(file.mimetype)) {
      throw AppError.badRequest('Only PDF, PNG or JPG files are allowed');
    }

    const order = await this.loadInternationalOrder(orderId, requesterId, scope);

    if (!order.internationalSubtype || !order.invoice) {
      throw AppError.badRequest('Order is missing international metadata');
    }
    const allowed = new Set(requiredDocumentsFor({
      subtype:           order.internationalSubtype,
      isGstInvoice:      order.invoice.isGstInvoice,
      hasDangerousGoods: order.hasDangerousGoods,
    }));
    if (!allowed.has(type)) {
      throw AppError.badRequest(`Document type "${type}" is not required for this order`);
    }

    // Replace existing doc of the same type
    const existing = (order.documents ?? []).find(d => d.type === type);
    if (existing) {
      try { await deleteFile(existing.filePath); } catch { /* best-effort */ }
      order.documents = order.documents.filter(d => d.type !== type);
    }

    let filePath: string;
    try {
      filePath = await uploadToPath(
        `orders/${String(order._id)}`,
        type,
        file.buffer,
        file.originalName,
        file.mimetype,
      );
    } catch (err) {
      console.error('Document storage upload failed:', err);
      throw new AppError(
        'INTERNAL_SERVER_ERROR',
        'File storage is currently unavailable. Please try again shortly (if this persists, the storage backend may be paused or misconfigured).',
        503,
      );
    }

    const newDoc = {
      type,
      fileName:   file.originalName,
      filePath,
      fileSize:   file.size,
      mimeType:   file.mimetype,
      uploadedAt: new Date(),
    };
    order.documents.push(newDoc);
    await order.save();
    return newDoc;
  }

  async removeInternationalDocument(
    orderId:     string,
    type:        DocumentType,
    requesterId: string,
    scope:       'client' | 'admin',
  ) {
    const order = await this.loadInternationalOrder(orderId, requesterId, scope);
    if (order.status !== ORDER_STATUS.NEW_ORDER) {
      throw AppError.badRequest('Documents can only be removed before the order is submitted');
    }

    const existing = (order.documents ?? []).find(d => d.type === type);
    if (!existing) throw AppError.notFound('Document');

    try { await deleteFile(existing.filePath); } catch { /* best-effort */ }
    order.documents = order.documents.filter(d => d.type !== type);
    await order.save();
  }

  /**
   * Validates the required-document set and transitions the order from
   * 'created' → 'manifested'. Phase 1 terminal status — M3 partner adapters
   * will progress further.
   */
  async submitInternationalOrder(
    orderId:     string,
    requesterId: string,
    scope:       'client' | 'admin',
  ) {
    const order = await this.loadInternationalOrder(orderId, requesterId, scope);

    if (order.status !== ORDER_STATUS.NEW_ORDER) {
      throw AppError.conflict(`Order has already been submitted (status: ${order.status})`);
    }

    const missing = missingDocuments(
      {
        subtype:           order.internationalSubtype!,
        isGstInvoice:      order.invoice!.isGstInvoice,
        hasDangerousGoods: order.hasDangerousGoods,
      },
      (order.documents ?? []).map(d => d.type),
    );
    if (missing.length > 0) {
      throw AppError.badRequest(`Missing required documents: ${missing.join(', ')}`);
    }

    // Rate-selection drift guard: if a rate was selected at booking time, ensure
    // the chosen card is still active and within its effective window. Tariffs get
    // reissued (a newer card supersedes and deactivates the old one), so a stale
    // selection must be re-picked rather than silently shipped at an expired price.
    if (order.selectedRateCardId) {
      const now = new Date();
      const card = await InternationalRateCard.findOne({
        _id:       order.selectedRateCardId,
        isActive:  true,
        deletedAt: null,
        effectiveFrom: { $lte: now },
        $or: [{ effectiveTo: null }, { effectiveTo: { $gte: now } }],
      });
      if (!card) {
        throw AppError.conflict(
          'The selected shipping rate is no longer available (the tariff was updated). Please re-compare rates and select again.',
        );
      }
    }

    const result = await this.updateOrderStatus(orderId, ORDER_STATUS.MANIFEST_GENERATED, {
      source:    scope === 'admin' ? TRACKING_SOURCE.ADMIN : TRACKING_SOURCE.SYSTEM,
      changedBy: scope === 'admin' ? requesterId : undefined,
      note:      'International booking submitted',
    });
    return result;
  }

  private buildOrderFromRow(row: BulkOrderRow) {
    return {
      orderType:     row.delivery_type,
      paymentMode:   row.payment_mode,
      orderAmount:   row.product_value,
      codAmount:     row.payment_mode === 'cod' ? (row.cod_amount ?? 0) : 0,
      pickup: {
        companyName: row.pickup_company_name || null,
        phone:       row.pickup_phone || null,
        email:       row.pickup_email || null,
        line1:       row.pickup_line1,
        line2:       row.pickup_line2 || undefined,
        city:        row.pickup_city,
        state:       row.pickup_state,
        pincode:     row.pickup_pincode,
        country:     row.pickup_country || 'India',
      },
      recipient: {
        name:  row.recipient_name,
        phone: row.recipient_phone,
        address: {
          line1:   row.address_line1,
          line2:   row.address_line2 || undefined,
          city:    row.city,
          state:   row.state,
          pincode: row.pincode,
          country: row.country || 'India',
        },
      },
      package: {
        weightGrams:  row.weight_grams,
        dimensions: (row.length_cm || row.width_cm || row.height_cm)
          ? { length: row.length_cm || null, width: row.width_cm || null, height: row.height_cm || null }
          : undefined,
        description:  row.description || undefined,
        description2: row.description2 || undefined,
      },
      sku:             row.sku || null,
      channelName:     row.channel_name || null,
      shipmentType:    row.shipment_type ?? 'forward',
      noOfBoxes:       row.no_of_boxes ?? 1,
      productValue:    row.product_value,
      hsnCode:         row.hsn_code || null,
      productCategory: row.product_category || null,
      unitOfProduct:   row.unit_of_product || null,
      csbType:         row.csb_type ?? null,
    };
  }

  private async calcBulkFreight(
    row: BulkOrderRow,
    rateCardCache: Map<string, IRateCard | null>,
    endClientId: string,
  ): Promise<{ estimatedFreight: number | null; originZone: string | null; destZone: string | null }> {
    let rateCard = rateCardCache.get(row.delivery_type);
    if (rateCard === undefined) {
      rateCard = await getRateCardForClient(endClientId, row.delivery_type as DeliveryType);
      rateCardCache.set(row.delivery_type, rateCard);
    }
    if (!rateCard) return { estimatedFreight: null, originZone: null, destZone: null };

    const freight = calculateFreight({
      pickupPincode:   row.pickup_pincode,
      deliveryPincode: row.pincode,
      weightGrams:     row.weight_grams,
      lengthCm:        row.length_cm || undefined,
      widthCm:         row.width_cm  || undefined,
      heightCm:        row.height_cm || undefined,
      orderAmount:     row.product_value,
      paymentMode:     row.payment_mode,
      codAmount:       row.payment_mode === 'cod' ? (row.cod_amount ?? 0) : 0,
      shipmentType:    row.shipment_type ?? 'forward',
      deliveryCity:    row.city,
      deliveryState:   row.state,
    }, rateCard);

    return { estimatedFreight: freight.total, originZone: freight.originZone, destZone: freight.destZone };
  }

  async bulkCreateOrders(endClientId: string, rows: BulkOrderRow[]) {
    const results: BulkCreatedEntry[] = [];
    const failed: { row: number; errors: string[] }[] = [];
    const rateCardCache  = new Map<string, IRateCard | null>();
    const pincodeCache   = new Map<string, PincodeRecord>();

    for (let i = 0; i < rows.length; i++) {
      try {
        const row = rows[i];
        const [pickupRec, deliveryRec] = await Promise.all([
          fetchPincode(pincodeCache, row.delivery_type, row.pickup_pincode),
          fetchPincode(pincodeCache, row.delivery_type, row.pincode),
        ]);
        const pincodeError = checkPincodeRules(
          row.delivery_type,
          row.pickup_pincode,  pickupRec,
          row.pincode,         deliveryRec,
          row.payment_mode,    row.payment_mode === 'cod' ? (row.cod_amount ?? 0) : 1,
        );
        if (pincodeError) { failed.push({ row: i + 2, errors: [pincodeError] }); continue; }

        const [orderNumber, freightData] = await Promise.all([
          generateOrderNumber(),
          this.calcBulkFreight(row, rateCardCache, endClientId),
        ]);
        const order = await Order.create({
          orderNumber,
          endClientId:   new mongoose.Types.ObjectId(endClientId),
          placedByAdmin: false,
          ...this.buildOrderFromRow(row),
          ...freightData,
        });
        await this.bootstrapTracking(order._id as mongoose.Types.ObjectId);
        results.push(toBulkEntry(i + 2, order, row));
      } catch (err) {
        failed.push({ row: i + 2, errors: [(err as Error).message] });
      }
    }

    return { successCount: results.length, failedCount: failed.length, created: results, failed };
  }

  async adminBulkCreateOrders(adminId: string, endClientId: string, rows: BulkOrderRow[]) {
    const client = await User.findOne({ _id: endClientId, role: ROLES.END_CLIENT, deletedAt: null });
    if (!client) throw AppError.notFound('Client');

    const results: BulkCreatedEntry[] = [];
    const failed: { row: number; errors: string[] }[] = [];
    const rateCardCache  = new Map<string, IRateCard | null>();
    const pincodeCache   = new Map<string, PincodeRecord>();

    for (let i = 0; i < rows.length; i++) {
      try {
        const row = rows[i];
        const [pickupRec, deliveryRec] = await Promise.all([
          fetchPincode(pincodeCache, row.delivery_type, row.pickup_pincode),
          fetchPincode(pincodeCache, row.delivery_type, row.pincode),
        ]);
        const pincodeError = checkPincodeRules(
          row.delivery_type,
          row.pickup_pincode,  pickupRec,
          row.pincode,         deliveryRec,
          row.payment_mode,    row.payment_mode === 'cod' ? (row.cod_amount ?? 0) : 1,
        );
        if (pincodeError) { failed.push({ row: i + 2, errors: [pincodeError] }); continue; }

        const [orderNumber, freightData] = await Promise.all([
          generateOrderNumber(),
          this.calcBulkFreight(row, rateCardCache, endClientId),
        ]);
        const order = await Order.create({
          orderNumber,
          endClientId:   new mongoose.Types.ObjectId(endClientId),
          placedByAdmin: true,
          placedBy:      new mongoose.Types.ObjectId(adminId),
          ...this.buildOrderFromRow(row),
          ...freightData,
        });
        await this.bootstrapTracking(order._id as mongoose.Types.ObjectId);
        results.push(toBulkEntry(i + 2, order, row));
      } catch (err) {
        failed.push({ row: i + 2, errors: [(err as Error).message] });
      }
    }

    return { successCount: results.length, failedCount: failed.length, created: results, failed };
  }

  async estimateRate(endClientId: string, orderType: DeliveryType, input: FreightInput) {
    const rateCard = await getRateCardForClient(endClientId, orderType);
    if (!rateCard) throw AppError.badRequest(`No rate card found for delivery type: ${orderType}`);

    let enrichedInput = input;
    if (orderType === 'b2c' && !input.deliveryCity) {
      const pin = await DeliveryTypePincode.findOne({
        deliveryTypeKey: 'b2c',
        pincode:         input.deliveryPincode,
        isActive:        true,
        deletedAt:       null,
      }).lean();
      if (pin) {
        enrichedInput = { ...input, deliveryCity: pin.city, deliveryState: pin.state };
      }
    }

    return calculateFreight(enrichedInput, rateCard);
  }

  async searchServiceablePincodes(
    deliveryTypeKey: string,
    search: string,
    limit: number,
    context?: 'pickup' | 'delivery',
    paymentMode?: 'prepaid' | 'cod',
  ) {
    const filter: Record<string, unknown> = { deliveryTypeKey, isActive: true, deletedAt: null };

    // FM/LM context filtering — treat records without serviceability field as 'FM + LM'
    if (context === 'pickup') {
      filter.$or = [
        { serviceability: { $in: ['FM + LM', 'FM Only'] } },
        { serviceability: { $exists: false } },
      ];
    } else if (context === 'delivery') {
      filter.$or = [
        { serviceability: { $in: ['FM + LM', 'LM Only'] } },
        { serviceability: { $exists: false } },
      ];
    }

    // Payment mode filtering — treat records without the field as prepaid-capable
    if (paymentMode === 'prepaid') {
      const prepaidCondition = { $or: [{ prepaid: true }, { prepaid: { $exists: false } }] };
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or as unknown[] }, prepaidCondition];
        delete filter.$or;
      } else {
        Object.assign(filter, prepaidCondition);
      }
    } else if (paymentMode === 'cod') {
      const codCondition = { $or: [{ cod: true }, { cod: { $exists: false } }] };
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or as unknown[] }, codCondition];
        delete filter.$or;
      } else {
        Object.assign(filter, codCondition);
      }
    }

    if (search) {
      const searchCondition = { $or: [
        { pincode: new RegExp(`^${search}`, 'i') },
        { city:    new RegExp(search, 'i') },
      ]};
      if (filter.$and) {
        (filter.$and as unknown[]).push(searchCondition);
      } else if (filter.$or) {
        filter.$and = [{ $or: filter.$or as unknown[] }, searchCondition];
        delete filter.$or;
      } else {
        Object.assign(filter, { $or: searchCondition.$or });
      }
    }

    const results = await DeliveryTypePincode.find(filter)
      .select('pincode city state district')
      .sort({ pincode: 1 })
      .limit(limit)
      .lean();
    return results.map(r => ({ pincode: r.pincode, city: r.district || r.city, state: r.state }));
  }
}

export default new OrderService();
