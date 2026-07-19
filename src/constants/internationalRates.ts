// International rate card constants.
// See features/13-international-rate-cards.md for the full spec.

export const INTL_PARTNERS = ['UPS', 'FEDEX', 'DHL', 'ARAMEX', 'GPX'] as const;
export type IntlPartner = (typeof INTL_PARTNERS)[number];

// How a weight slab is priced.
export const INTL_BILLING_TYPES = ['fixed', 'per_kg'] as const;
export type IntlBillingType = (typeof INTL_BILLING_TYPES)[number];

// How a surcharge is applied.
export const INTL_CHARGE_BASIS = ['flat', 'per_kg', 'per_shipment'] as const;
export type IntlChargeBasis = (typeof INTL_CHARGE_BASIS)[number];

// International CSB shipment types (used to gate CSB-V charges).
export const INTL_SHIPMENT_TYPES = ['CSB-IV', 'CSB-V', 'COMMERCIAL_CARGO'] as const;
export type IntlShipmentType = (typeof INTL_SHIPMENT_TYPES)[number];

// Sensible defaults applied by importers when a sheet omits them.
export const DEFAULT_VOLUMETRIC_DIVISOR = 5000;
export const DEFAULT_GST_PERCENT = 18;

// Fuel-surcharge factors observed in the supplied sheets.
export const UPS_FUEL_PERCENT = 39;      // sheet factor 1.39
export const FEDEX_FUEL_PERCENT = 38.25; // sheet factor 1.3825

// UPS US-inbound surcharge (per shipment, USA only).
export const UPS_US_INBOUND_FEE = 218;
