import mongoose, { Document, Schema } from 'mongoose';
import { ORDER_STATUS, PAYMENT_MODE, OrderStatus, PaymentMode } from '../constants/order';

export interface IOrder extends Document {
  orderNumber: string;
  endClientId: mongoose.Types.ObjectId;
  status: OrderStatus;
  paymentMode: PaymentMode;
  orderAmount: number;
  codAmount: number;
  recipient: {
    name: string;
    phone: string;
    address: {
      line1: string;
      line2: string | null;
      city: string;
      state: string;
      pincode: string;
    };
  };
  package: {
    weightGrams: number;
    description: string | null;
  };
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
    recipient: {
      name:  { type: String, required: true, trim: true },
      phone: { type: String, required: true, trim: true },
      address: {
        line1:   { type: String, required: true, trim: true },
        line2:   { type: String, default: null },
        city:    { type: String, required: true, trim: true },
        state:   { type: String, required: true, trim: true },
        pincode: { type: String, required: true, trim: true },
      },
    },
    package: {
      weightGrams: { type: Number, required: true },
      description: { type: String, default: null },
    },
    placedByAdmin: { type: Boolean, default: false },
    placedBy:      { type: Schema.Types.ObjectId, ref: 'User', default: null },
    notes:         { type: String, default: null },
    deletedAt:     { type: Date, default: null },
  },
  { timestamps: true },
);

orderSchema.index({ endClientId: 1, createdAt: -1 });
orderSchema.index({ status: 1 });
orderSchema.index({ orderNumber: 1 });

export const Order = mongoose.model<IOrder>('Order', orderSchema);
