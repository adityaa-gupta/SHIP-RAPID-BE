import mongoose, { Document, Schema } from 'mongoose';
import { ORDER_STATUS, TRACKING_SOURCE, OrderStatus, TrackingSource } from '../constants/order';

export interface IOrderTracking extends Document {
  orderId:       mongoose.Types.ObjectId;
  status:        OrderStatus;
  partnerStatus: string | null;
  partnerEventId: string | null;   // courier history-event id (tracking-sync dedupe)
  source:        TrackingSource;
  changedBy:     mongoose.Types.ObjectId | null;
  note:          string | null;
  createdAt:     Date;
  updatedAt:     Date;
}

const orderTrackingSchema = new Schema<IOrderTracking>(
  {
    orderId: {
      type: Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(ORDER_STATUS),
      required: true,
    },
    partnerStatus:  { type: String, default: null, trim: true },
    partnerEventId: { type: String, default: null },
    source: {
      type: String,
      enum: Object.values(TRACKING_SOURCE),
      required: true,
    },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    note:      { type: String, default: null, trim: true },
  },
  { timestamps: true },
);

orderTrackingSchema.index({ orderId: 1, createdAt: -1 });
orderTrackingSchema.index({ createdAt: -1 });
orderTrackingSchema.index({ status: 1, createdAt: -1 });
orderTrackingSchema.index({ orderId: 1, partnerEventId: 1 });   // dedupe courier history

export const OrderTracking = mongoose.model<IOrderTracking>('OrderTracking', orderTrackingSchema);
