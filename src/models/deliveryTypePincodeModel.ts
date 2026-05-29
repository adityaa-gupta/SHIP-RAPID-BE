import mongoose, { Document, Schema } from 'mongoose';
import { DELIVERY_TYPES } from '../constants/deliveryTypes';

export type ServiceabilityType = 'FM + LM' | 'FM Only' | 'LM Only';

export interface IDeliveryTypePincode extends Document {
  deliveryTypeKey: string;
  pincode:         string;
  state:           string;
  city:            string;
  district:        string;
  isActive:        boolean;
  serviceability:  ServiceabilityType;
  prepaid:         boolean;
  cod:             boolean;
  fmCenter:        string;
  lmCenter:        string;
  deletedAt:       Date | null;
}

const deliveryTypePincodeSchema = new Schema<IDeliveryTypePincode>(
  {
    deliveryTypeKey: { type: String, enum: DELIVERY_TYPES, required: true },
    pincode:         { type: String, required: true },
    state:           { type: String, default: '' },
    city:            { type: String, default: '' },
    district:        { type: String, default: '' },
    isActive:        { type: Boolean, default: true },
    serviceability:  { type: String, enum: ['FM + LM', 'FM Only', 'LM Only'], default: 'FM + LM' },
    prepaid:         { type: Boolean, default: true },
    cod:             { type: Boolean, default: false },
    fmCenter:        { type: String, default: '' },
    lmCenter:        { type: String, default: '' },
    deletedAt:       { type: Date, default: null },
  },
  { timestamps: true },
);

// Unique per delivery type × pincode
deliveryTypePincodeSchema.index({ deliveryTypeKey: 1, pincode: 1 }, { unique: true });
deliveryTypePincodeSchema.index({ deliveryTypeKey: 1, isActive: 1 });
deliveryTypePincodeSchema.index({ deliveryTypeKey: 1, state: 1 });

export const DeliveryTypePincode = mongoose.model<IDeliveryTypePincode>('DeliveryTypePincode', deliveryTypePincodeSchema);
