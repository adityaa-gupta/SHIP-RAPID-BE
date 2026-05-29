import mongoose, { Document, Schema } from 'mongoose';
import { DELIVERY_TYPES, type DeliveryType as DeliveryTypeKey } from '../constants/deliveryTypes';

export interface IDeliveryTypeConfig {
  maxWeightKg: number | null;
  minWeightKg: number | null;
}

export interface IDeliveryType extends Document {
  key:         DeliveryTypeKey;
  name:        string;
  description: string;
  isActive:    boolean;
  config:      IDeliveryTypeConfig;
  deletedAt:   Date | null;
  createdAt:   Date;
  updatedAt:   Date;
}

const configSchema = new Schema<IDeliveryTypeConfig>(
  {
    maxWeightKg: { type: Number, default: null },
    minWeightKg: { type: Number, default: null },
  },
  { _id: false },
);

const deliveryTypeSchema = new Schema<IDeliveryType>(
  {
    key: { type: String, enum: DELIVERY_TYPES, required: true, unique: true },
    name:        { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    isActive:    { type: Boolean, default: true },
    config:      { type: configSchema, default: () => ({ maxWeightKg: null, minWeightKg: null }) },
    deletedAt:   { type: Date, default: null },
  },
  { timestamps: true },
);

deliveryTypeSchema.index({ isActive: 1 });

export const DeliveryTypeModel = mongoose.model<IDeliveryType>('DeliveryType', deliveryTypeSchema);
