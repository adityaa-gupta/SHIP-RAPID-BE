import mongoose, { Document, Schema } from 'mongoose';

export type ServiceabilityType = 'FM + LM' | 'FM Only' | 'LM Only';
export type ServiceabilityStatus = 'active' | 'inactive';

export interface IB2CServiceability extends Document {
  pincode:        string;
  state:          string;
  city:           string;
  fmCenter:       string | null;
  lmCenter:       string | null;
  prepaid:        boolean;
  cod:            boolean;
  serviceability: ServiceabilityType;
  status:         ServiceabilityStatus;
  deletedAt:      Date | null;
}

const b2cServiceabilitySchema = new Schema<IB2CServiceability>(
  {
    pincode:        { type: String, required: true, unique: true, index: true },
    state:          { type: String, required: true },
    city:           { type: String, required: true },
    fmCenter:       { type: String, default: null },
    lmCenter:       { type: String, default: null },
    prepaid:        { type: Boolean, default: false },
    cod:            { type: Boolean, default: false },
    serviceability: { type: String, enum: ['FM + LM', 'FM Only', 'LM Only'], required: true },
    status:         { type: String, enum: ['active', 'inactive'], default: 'active' },
    deletedAt:      { type: Date, default: null },
  },
  { timestamps: true },
);

b2cServiceabilitySchema.index({ state: 1, status: 1 });
b2cServiceabilitySchema.index({ cod: 1, prepaid: 1, status: 1 });

export const B2CServiceability = mongoose.model<IB2CServiceability>('B2CServiceability', b2cServiceabilitySchema);
