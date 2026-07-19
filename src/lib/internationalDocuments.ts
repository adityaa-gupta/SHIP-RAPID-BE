import { INTERNATIONAL_SUBTYPES, DOCUMENT_TYPES, InternationalSubtype, DocumentType } from '../constants/internationalShipment';

interface RequirementInput {
  subtype:            InternationalSubtype;
  isGstInvoice:       boolean;
  hasDangerousGoods:  boolean;
}

/**
 * Source of truth for which document types a particular international order needs.
 * Used by both the order validator (to whitelist incoming uploads) and the submit
 * endpoint (to reject incomplete submissions). The FE wizard mirrors the same
 * helper in its own `lib/internationalDocuments.ts`.
 *
 * Conditional rules:
 *   - LUT  required iff invoice is non-GST.
 *   - MSDS required iff shipment contains Dangerous Goods.
 */
export function requiredDocumentsFor(input: RequirementInput): DocumentType[] {
  const docs: DocumentType[] = [];

  if (input.subtype === INTERNATIONAL_SUBTYPES.CSB_IV) {
    docs.push(DOCUMENT_TYPES.AADHAAR);
  } else {
    // CSB-V and COMMERCIAL_CARGO share the same document set
    docs.push(
      DOCUMENT_TYPES.PAN,
      DOCUMENT_TYPES.GST_CERTIFICATE,
      DOCUMENT_TYPES.IEC_CERTIFICATE,
      DOCUMENT_TYPES.AD_CODE,
      DOCUMENT_TYPES.COMMERCIAL_INVOICE,
    );
  }

  if (!input.isGstInvoice) docs.push(DOCUMENT_TYPES.LUT);
  if (input.hasDangerousGoods) docs.push(DOCUMENT_TYPES.MSDS);

  return docs;
}

/**
 * Compares the required set against a list of already-uploaded document types.
 * Returns the missing types (empty array → submission is allowed).
 */
export function missingDocuments(
  input: RequirementInput,
  uploadedTypes: DocumentType[],
): DocumentType[] {
  const required = new Set(requiredDocumentsFor(input));
  for (const t of uploadedTypes) required.delete(t);
  return [...required];
}
