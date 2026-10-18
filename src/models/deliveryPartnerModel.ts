import mongoose, { Document, Schema } from 'mongoose';
import { DELIVERY_TYPES, type DeliveryType } from '../constants/deliveryTypes';

// A courier partner Ship-Rapid can route orders to. `code` is the adapter
// registry key (e.g. 'boxd'). Credentials are AES-256-GCM encrypted (lib/crypto).
export interface IDeliveryPartner extends Document {
  name: string;
  code: string;                       // unique adapter key, e.g. 'boxd'
  isActive: boolean;
  supportedOrderTypes: DeliveryType[]; // e.g. ['b2c']
  baseUrl: string | null;             // overrides the adapter's env default
  credentials: string | null;        // encrypted JSON, e.g. { token }
  preferredCouriers: string[];        // courier_keyword preference (partner default)
  hasApi: boolean;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const deliveryPartnerSchema = new Schema<IDeliveryPartner>(
  {
    name:                { type: String, required: true, trim: true },
    code:                { type: String, required: true, trim: true, lowercase: true },
    isActive:            { type: Boolean, default: true },
    supportedOrderTypes: { type: [String], enum: DELIVERY_TYPES, default: [] },
    baseUrl:             { type: String, default: null },
    credentials:         { type: String, default: null, select: false }, // never returned by default
    preferredCouriers:   { type: [String], default: [] },
    hasApi:              { type: Boolean, default: true },
    deletedAt:           { type: Date, default: null },
  },
  { timestamps: true },
);

deliveryPartnerSchema.index({ code: 1, deletedAt: 1 });
deliveryPartnerSchema.index({ isActive: 1, deletedAt: 1 });

export const DeliveryPartner = mongoose.model<IDeliveryPartner>('DeliveryPartner', deliveryPartnerSchema);
