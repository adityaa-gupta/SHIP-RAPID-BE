import { z } from 'zod';
import { BUSINESS_TYPES } from '../constants/kyc';

export const submitKycSchema = z.object({
  // Address
  addressLine1: z.string().min(1, 'Address is required'),
  addressLine2: z.string().optional(),
  addressCity: z.string().min(1, 'City is required'),
  addressState: z.string().min(1, 'State is required'),
  addressPincode: z.string().regex(/^\d{6}$/, 'Enter a valid 6-digit pincode'),
  addressCountry: z.string().default('India'),

  // Business
  businessName: z.string().min(2, 'Business name is required'),
  businessType: z.enum([
    BUSINESS_TYPES.DOMESTIC_INDIVIDUAL,
    BUSINESS_TYPES.DOMESTIC_COMPANY,
    BUSINESS_TYPES.INTERNATIONAL_INDIVIDUAL,
    BUSINESS_TYPES.INTERNATIONAL_COMPANY,
  ]),
  gstin: z.string().optional(),
  // multer puts pan text + pan file under same key → req.body.pan may be an array; take first string
  pan: z.preprocess(
    (val) => (Array.isArray(val) ? val.find((v) => typeof v === 'string') ?? val[0] : val),
    z.string().regex(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/, 'Enter a valid PAN (e.g. ABCDE1234F)'),
  ),
  aadhaarLast4: z.string().regex(/^\d{4}$/, 'Enter last 4 digits of Aadhaar'),
  tan: z.string().optional(),
  iec: z.string().optional(),
  adCode: z.string().optional(),

  // Bank
  bankAccountNumber: z.string().min(9, 'Enter a valid account number').max(18),
  bankIfsc: z
    .string()
    .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid IFSC code (e.g. SBIN0123456)'),
  bankName: z.string().min(2, 'Bank name is required'),

  // Primary mobile (can be submitted via form directly)
  mobile: z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number').optional(),

  // Alternate contacts (come as flat strings from FormData; normalized in service)
  alternateEmails: z.union([z.string(), z.array(z.string())]).optional(),
  alternateMobiles: z.union([z.string(), z.array(z.string())]).optional(),
});

export const reviewKycSchema = z.object({
  status: z.enum(['approved', 'rejected', 'on_hold']),
  reviewNote: z.string().optional(),
});

export type SubmitKycInput = z.infer<typeof submitKycSchema>;
export type ReviewKycInput = z.infer<typeof reviewKycSchema>;
