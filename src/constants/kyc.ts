export const BUSINESS_TYPES = {
  DOMESTIC_INDIVIDUAL: "domestic_individual",
  DOMESTIC_COMPANY: "domestic_company",
  INTERNATIONAL_INDIVIDUAL: "international_individual",
  INTERNATIONAL_COMPANY: "international_company",
} as const;

export type BusinessType = (typeof BUSINESS_TYPES)[keyof typeof BUSINESS_TYPES];

export const KYC_STATUS = {
  DRAFT: "draft",
  SUBMITTED: "submitted",
  APPROVED: "approved",
  REJECTED: "rejected",
  ON_HOLD: "on_hold",
} as const;

export type KycStatus = (typeof KYC_STATUS)[keyof typeof KYC_STATUS];

export const REQUIRED_DOCS: Record<BusinessType, string[]> = {
  domestic_individual:     ["pan", "aadhaar", "gst", "cancelled_cheque"],
  domestic_company:        ["pan", "aadhaar", "gst", "tan", "certificate_of_incorporation", "cancelled_cheque"],
  international_individual:["aadhaar", "gst", "pan"],
  international_company:   ["aadhaar", "gst", "pan", "iec", "ad_code", "tan"],
};

// Docs that are optional extras (not required but available to upload)
export const OPTIONAL_DOCS: Partial<Record<BusinessType, string[]>> = {
  domestic_company: ["msme_certificate", "non_msme_declaration"],
};

export const DOC_LABELS: Record<string, string> = {
  pan: "PAN Card",
  aadhaar: "Aadhaar Card",
  gst: "GST Certificate",
  cancelled_cheque: "Cancelled Cheque",
  tan: "TAN Certificate",
  certificate_of_incorporation: "Certificate of Incorporation",
  msme_certificate: "MSME Certificate",
  non_msme_declaration: "NON MSME Declaration",
  iec: "IEC Certificate",
  ad_code: "Ad Code",
};
