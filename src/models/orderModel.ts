import mongoose, { Document, Schema } from 'mongoose';
import { ORDER_STATUS, PAYMENT_MODE, SHIPMENT_TYPE, OrderStatus, PaymentMode, ShipmentType } from '../constants/order';
import { DELIVERY_TYPES, type DeliveryType } from '../constants/deliveryTypes';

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

  qcRequired: boolean;
  placedByAdmin: boolean;
  placedBy: mongoose.Types.ObjectId | null;
  notes: string | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const orderSchema = new Schema<IOrder>(
  {
    orderNumber: { type: String, required: true, unique: true },
    endClientId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: {
      type: String,
      enum: Object.values(ORDER_STATUS),
      default: ORDER_STATUS.CREATED,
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

    qcRequired:    { type: Boolean, default: false },
    placedByAdmin: { type: Boolean, default: false },
    placedBy:      { type: Schema.Types.ObjectId, ref: 'User', default: null },
    notes:         { type: String, default: null },
    deletedAt:     { type: Date, default: null },
  },
  { timestamps: true },
);

orderSchema.index({ endClientId: 1, createdAt: -1 });
orderSchema.index({ status: 1 });
orderSchema.index({ 'pickup.pincode': 1 });
orderSchema.index({ 'recipient.address.pincode': 1 });

export const Order = mongoose.model<IOrder>('Order', orderSchema);
