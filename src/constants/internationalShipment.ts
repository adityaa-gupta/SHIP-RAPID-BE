export const INTERNATIONAL_SUBTYPES = {
  CSB_IV:           'CSB-IV',           // Personal shipment
  CSB_V:            'CSB-V',            // Business export
  COMMERCIAL_CARGO: 'COMMERCIAL_CARGO', // Commercial / cargo shipment
} as const;

export const DOCUMENT_TYPES = {
  AADHAAR:            'aadhaar',
  PAN:                'pan',
  GST_CERTIFICATE:    'gst_certificate',
  IEC_CERTIFICATE:    'iec_certificate',
  AD_CODE:            'ad_code',
  COMMERCIAL_INVOICE: 'commercial_invoice',
  LUT:                'lut',  // required iff invoice.isGstInvoice === false
  MSDS:               'msds', // required iff hasDangerousGoods === true
} as const;

export type InternationalSubtype = (typeof INTERNATIONAL_SUBTYPES)[keyof typeof INTERNATIONAL_SUBTYPES];
export type DocumentType         = (typeof DOCUMENT_TYPES)[keyof typeof DOCUMENT_TYPES];
