import mongoose, { Schema, Document, Types } from "mongoose";
import {
  BusinessType,
  KycStatus,
  BUSINESS_TYPES,
  KYC_STATUS,
} from "../constants/kyc";

export interface IKycDocument {
  type: string;
  label: string;
  filePath: string;
  originalName: string;
  mimeType: string;
  uploadedAt: Date;
}

export interface IKyc extends Document {
  endClientId: Types.ObjectId;

  // Snapshot of user contact info at submission time
  email: string;
  name: string;
  mobile: string;
  alternateEmails: string[];
  alternateMobiles: string[];

  // Address
  address: {
    line1: string;
    line2?: string;
    city: string;
    state: string;
    pincode: string;
    country: string;
  };

  // Business
  businessName: string;
  businessType: BusinessType;
  gstin?: string;
  pan: string;
  aadhaarLast4: string;
  tan?: string;
  iec?: string;
  adCode?: string;

  // Bank
  bankAccountNumber: string;
  bankIfsc: string;
  bankName: string;

  // Documents
  documents: IKycDocument[];

  // Review
  status: KycStatus;
  reviewNote?: string;
  reviewedBy?: Types.ObjectId;
  reviewedAt?: Date;
  submittedAt: Date;
  deletedAt: Date | null;
}

const kycDocumentSchema = new Schema<IKycDocument>(
  {
    type: { type: String, required: true },
    label: { type: String, required: true },
    filePath: { type: String, required: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const kycSchema = new Schema<IKyc>(
  {
    endClientId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    email: { type: String, required: true, lowercase: true },
    name: { type: String, required: true },
    mobile: { type: String, required: true },
    alternateEmails: { type: [String], default: [] },
    alternateMobiles: { type: [String], default: [] },
    address: {
      line1: { type: String, required: true },
      line2: { type: String },
      city: { type: String, required: true },
      state: { type: String, required: true },
      pincode: { type: String, required: true },
      country: { type: String, required: true, default: "India" },
    },
    businessName: { type: String, required: true },
    businessType: {
      type: String,
      enum: Object.values(BUSINESS_TYPES),
      required: true,
    },
    gstin: { type: String },
    pan: { type: String, required: true },
    aadhaarLast4: { type: String, required: true },
    tan: { type: String },
    iec: { type: String },
    adCode: { type: String },
    bankAccountNumber: { type: String, required: true },
    bankIfsc: { type: String, required: true },
    bankName: { type: String, required: true },
    documents: { type: [kycDocumentSchema], default: [] },
    status: {
      type: String,
      enum: Object.values(KYC_STATUS),
      default: KYC_STATUS.DRAFT,
    },
    reviewNote: { type: String },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reviewedAt: { type: Date },
    submittedAt: { type: Date, default: Date.now },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

kycSchema.index({ endClientId: 1 }, { unique: true });
kycSchema.index({ status: 1 });

export const Kyc = mongoose.model<IKyc>("Kyc", kycSchema);
