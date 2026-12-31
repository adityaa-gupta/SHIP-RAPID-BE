import mongoose, { Document, Schema } from 'mongoose';
import { ORDER_STATUS, PAYMENT_MODE, SHIPMENT_TYPE, OrderStatus, PaymentMode, ShipmentType } from '../constants/order';
import { DELIVERY_TYPES, type DeliveryType } from '../constants/deliveryTypes';
import { INTERNATIONAL_SUBTYPES, DOCUMENT_TYPES, InternationalSubtype, DocumentType } from '../constants/internationalShipment';

export interface IOrderLineItem {
  description:  string;
  hsnCode:      string;
  noOfBoxes:    number;
  units:        number;
  unitPrice:    number;
  productValue: number;  // server-derived = units × unitPrice
  weightGrams:  number;
  dimensions: {
    length: number;
    width:  number;
    height: number;
  };
}

export interface IOrderDocument {
  type:       DocumentType;
  fileName:   string;
  filePath:   string;  // Supabase Storage public URL
  fileSize:   number;
  mimeType:   string;
  uploadedAt: Date;
}

export interface IOrder extends Document {
  orderNumber: string;
  endClientId: mongoose.Types.ObjectId;
  status: OrderStatus;
  paymentMode: PaymentMode;
  orderAmount: number;
  codAmount: number;

  // Origin — where to collect the shipment from
  pickup: {
    companyName: string | null;
    phone: string | null;
    email: string | null;
    line1: string;
    line2: string | null;
    city: string;
    state: string;
    pincode: string;
    country: string;
  };

  // Destination
  recipient: {
    name: string;
    phone: string;
    address: {
      line1: string;
      line2: string | null;
      city: string;
      state: string;
      pincode: string;
      country: string;
    };
  };

  // Package dimensions + weight
  package: {
    weightGrams: number;
    dimensions: {
      length: number | null;
      width: number | null;
      height: number | null;
    } | null;
    description: string | null;
    description2: string | null;
  };

  // Shipment metadata
  orderType: DeliveryType;
  sku: string | null;
  channelName: string | null;
  shipmentType: ShipmentType;
  noOfBoxes: number;

  // Product / commerce info
  productValue: number | null;
  hsnCode: string | null;
  productCategory: string | null;
  unitOfProduct: number | null;

  // International only
  csbType: 'CSB-4' | 'CSB-5' | null;
  commercialShipment: boolean | null;

  estimatedFreight: number | null;
  originZone: string | null;
  destZone: string | null;

  selectedRateCardId: mongoose.Types.ObjectId | null;
  selectedPartner: string | null;
  selectedProduct: string | null;

  // ── Courier dispatch (M3 — Boxd and future adapters) ─────────────────────
  assignedPartnerId: mongoose.Types.ObjectId | null;  // which DeliveryPartner handled it
  partnerOrderId: string | null;        // courier's order id (Boxd `id`)
  partnerShipmentId: string | null;
  awb: string | null;
  partnerCourierName: string | null;
  partnerCourierKeyword: string | null;
  routeCode: string | null;
  partnerCharges: { freight: number; cod: number; total: number } | null; // courier cost, NOT our freight
  boxdWarehouseId: number | null;
  labelUrl: string | null;              // OUR Supabase URL (not the courier's expiring one)
  dispatchError: string | null;         // last dispatch error; cleared on success
  dispatchingAt: Date | null;           // set while a dispatch/cancel is in flight (prevents double booking)
  leftoverBoxdOrderId: string | null;   // unshipped copy still on Boxd that we could not cancel; an admin must

  qcRequired: boolean;
  placedByAdmin: boolean;
  placedBy: mongoose.Types.ObjectId | null;
  notes: string | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;

  // International booking fields (null for domestic orders)
  internationalSubtype: InternationalSubtype | null;
  shipper: {
    aadhaarNumber: string;  // 12 digits — TODO: encrypt at rest (PHASE 2)
  } | null;
  consignee: {
    name:        string;
    line1:       string;
    line2:       string | null;
    city:        string;
    state:       string | null;
    postalCode:  string;
    countryIso2: string;
    mobile:      string;
    email:       string;
  } | null;
  lineItems: IOrderLineItem[];
  invoice: {
    number:       string;
    date:         Date;
    description:  string;
    totalBoxes:   number;
    totalAmount:  number;
    isGstInvoice: boolean;
    lutNumber:    string | null;
  } | null;
  hasDangerousGoods: boolean;
  documents: IOrderDocument[];
}

const orderSchema = new Schema<IOrder>(
  {
    orderNumber: { type: String, required: true, unique: true },
    endClientId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: {
      type: String,
      enum: Object.values(ORDER_STATUS),
      default: ORDER_STATUS.NEW_ORDER,
      required: true,
    },
    paymentMode: {
      type: String,
      enum: Object.values(PAYMENT_MODE),
      default: PAYMENT_MODE.COD,
      required: true,
    },
    orderAmount: { type: Number, required: true, default: 0 },
    codAmount:   { type: Number, default: 0 },

    pickup: {
      companyName: { type: String, default: null, trim: true },
      phone:       { type: String, default: null, trim: true },
      email:       { type: String, default: null, trim: true },
      line1:       { type: String, required: true, trim: true },
      line2:       { type: String, default: null },
      city:        { type: String, required: true, trim: true },
      state:       { type: String, required: true, trim: true },
      pincode:     { type: String, required: true, trim: true },
      country:     { type: String, default: 'India', trim: true },
    },

    recipient: {
      name:  { type: String, required: true, trim: true },
      phone: { type: String, required: true, trim: true },
      address: {
        line1:   { type: String, required: true, trim: true },
        line2:   { type: String, default: null },
        city:    { type: String, required: true, trim: true },
        state:   { type: String, required: true, trim: true },
        pincode: { type: String, required: true, trim: true },
        country: { type: String, default: 'India', trim: true },
      },
    },

    package: {
      weightGrams: { type: Number, required: true },
      dimensions: {
        length: { type: Number, default: null },
        width:  { type: Number, default: null },
        height: { type: Number, default: null },
      },
      description:  { type: String, default: null },
      description2: { type: String, default: null },
    },

    orderType: { type: String, enum: DELIVERY_TYPES, required: true, default: 'b2b' },
    sku:          { type: String, default: null, trim: true },
    channelName:  { type: String, default: null, trim: true },
    shipmentType: {
      type: String,
      enum: Object.values(SHIPMENT_TYPE),
      default: SHIPMENT_TYPE.FORWARD,
    },
    noOfBoxes:    { type: Number, default: 1 },

    productValue:    { type: Number, default: null },
    hsnCode:         { type: String, default: null, trim: true },
    productCategory: { type: String, default: null, trim: true },
    unitOfProduct:   { type: Number, default: null },

    csbType:            { type: String, enum: ['CSB-4', 'CSB-5', null], default: null },
    commercialShipment: { type: Boolean, default: null },

    estimatedFreight: { type: Number, default: null },
    originZone:       { type: String, default: null },
    destZone:         { type: String, default: null },

    // Selected international rate card (compare-then-select on the booking wizard)
    selectedRateCardId: { type: Schema.Types.ObjectId, ref: 'InternationalRateCard', default: null },
    selectedPartner:    { type: String, default: null },
    selectedProduct:    { type: String, default: null },

    // ── Courier dispatch (M3) ────────────────────────────────────────────────
    assignedPartnerId:     { type: Schema.Types.ObjectId, ref: 'DeliveryPartner', default: null },
    partnerOrderId:        { type: String, default: null },
    partnerShipmentId:     { type: String, default: null },
    awb:                   { type: String, default: null },
    partnerCourierName:    { type: String, default: null },
    partnerCourierKeyword: { type: String, default: null },
    routeCode:             { type: String, default: null },
    partnerCharges:        { type: { freight: Number, cod: Number, total: Number }, default: null, _id: false },
    boxdWarehouseId:       { type: Number, default: null },
    labelUrl:              { type: String, default: null },
    dispatchError:         { type: String, default: null },
    leftoverBoxdOrderId:   { type: String, default: null },
    dispatchingAt:         { type: Date, default: null },

    qcRequired:    { type: Boolean, default: false },
    placedByAdmin: { type: Boolean, default: false },
    placedBy:      { type: Schema.Types.ObjectId, ref: 'User', default: null },
    notes:         { type: String, default: null },
    deletedAt:     { type: Date, default: null },

    // ── International booking fields ─────────────────────────────────────────
    internationalSubtype: {
      type:    String,
      enum:    [...Object.values(INTERNATIONAL_SUBTYPES), null],
      default: null,
    },
    shipper: {
      type: new Schema(
        { aadhaarNumber: { type: String, required: true, trim: true } },
        { _id: false },
      ),
      default: null,
    },
    consignee: {
      type: new Schema(
        {
          name:        { type: String, required: true, trim: true },
          line1:       { type: String, required: true, trim: true },
          line2:       { type: String, default: null },
          city:        { type: String, required: true, trim: true },
          state:       { type: String, default: null },
          postalCode:  { type: String, required: true, trim: true },
          countryIso2: { type: String, required: true, trim: true, uppercase: true },
          mobile:      { type: String, required: true, trim: true },
          email:       { type: String, required: true, trim: true, lowercase: true },
        },
        { _id: false },
      ),
      default: null,
    },
    lineItems: {
      type: [new Schema<IOrderLineItem>(
        {
          description:  { type: String, required: true, trim: true },
          hsnCode:      { type: String, required: true, trim: true },
          noOfBoxes:    { type: Number, required: true },
          units:        { type: Number, required: true },
          unitPrice:    { type: Number, required: true },
          productValue: { type: Number, required: true },
          weightGrams:  { type: Number, required: true },
          dimensions: {
            length: { type: Number, required: true },
            width:  { type: Number, required: true },
            height: { type: Number, required: true },
          },
        },
        { _id: false },
      )],
      default: [],
    },
    invoice: {
      type: new Schema(
        {
          number:       { type: String, required: true, trim: true },
          date:         { type: Date, required: true },
          description:  { type: String, required: true, trim: true },
          totalBoxes:   { type: Number, required: true },
          totalAmount:  { type: Number, required: true },
          isGstInvoice: { type: Boolean, required: true },
          lutNumber:    { type: String, default: null, trim: true },
        },
        { _id: false },
      ),
      default: null,
    },
    hasDangerousGoods: { type: Boolean, default: false },
    documents: {
      type: [new Schema<IOrderDocument>(
        {
          type:       { type: String, enum: Object.values(DOCUMENT_TYPES), required: true },
          fileName:   { type: String, required: true },
          filePath:   { type: String, required: true },
          fileSize:   { type: Number, required: true },
          mimeType:   { type: String, required: true },
          uploadedAt: { type: Date, default: Date.now },
        },
        { _id: false },
      )],
      default: [],
    },
  },
  { timestamps: true },
);

orderSchema.index({ endClientId: 1, createdAt: -1 });
orderSchema.index({ status: 1 });
orderSchema.index({ 'pickup.pincode': 1 });
orderSchema.index({ 'recipient.address.pincode': 1 });
orderSchema.index({ awb: 1 });                              // courier tracking lookup
orderSchema.index({ assignedPartnerId: 1, awb: 1 });        // tracking-sync: active shipments by partner

export const Order = mongoose.model<IOrder>('Order', orderSchema);
