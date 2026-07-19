import mongoose, { Document, Schema } from 'mongoose';
import { INTL_PARTNERS, type IntlPartner } from '../constants/internationalRates';

// ODA (Out of Delivery Area) master — kept separate from the rate card per spec,
// because it's a large, independently-updated postcode list.
export interface IInternationalOdaPincode extends Document {
  partner:    IntlPartner;
  country:    string;
  postalCode: string;
  charge:     number;    // ₹ per shipment
  isActive:   boolean;
  deletedAt:  Date | null;
  createdAt:  Date;
  updatedAt:  Date;
}

const odaSchema = new Schema<IInternationalOdaPincode>(
  {
    partner:    { type: String, enum: INTL_PARTNERS, required: true },
    country:    { type: String, required: true, trim: true },
    postalCode: { type: String, required: true, trim: true },
    charge:     { type: Number, required: true, default: 0 },
    isActive:   { type: Boolean, default: true },
    deletedAt:  { type: Date, default: null },
  },
  { timestamps: true },
);

odaSchema.index({ partner: 1, country: 1, postalCode: 1 });
odaSchema.index({ deletedAt: 1 });

export const InternationalOdaPincode = mongoose.model<IInternationalOdaPincode>(
  'InternationalOdaPincode',
  odaSchema,
);
