import mongoose, { Document, Schema } from 'mongoose';

export type ZoneCategory = 'local' | 'metro' | 'regional' | 'special';

export interface IPincode extends Document {
  pincode:      string;
  city:         string;
  district:     string;
  state:        string;
  zoneCategory: ZoneCategory | null;
}

const pincodeSchema = new Schema<IPincode>(
  {
    pincode:      { type: String, required: true, unique: true, index: true },
    city:         { type: String, required: true },
    district:     { type: String, required: true },
    state:        { type: String, required: true },
    zoneCategory: { type: String, enum: ['local', 'metro', 'regional', 'special'], default: null },
  },
  { timestamps: false },
);

pincodeSchema.index({ state: 1 });

export const Pincode = mongoose.model<IPincode>('Pincode', pincodeSchema);
