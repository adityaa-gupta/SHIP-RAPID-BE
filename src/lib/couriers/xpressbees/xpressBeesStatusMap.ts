import { ORDER_STATUS, OrderStatus } from '../../../constants/order';

// XpressBees raw status → Ship-Rapid 16-value operational enum.
// Raw status is always preserved in order_trackings.partnerStatus.
// XpressBees uses short code + description; we match on the short code (lowercase).

const MAP: Record<string, OrderStatus> = {
  // Pickup / manifested
  pkt:  ORDER_STATUS.ORDER_SHIPPED,         // Picked Up
  ofp:  ORDER_STATUS.MANIFEST_GENERATED,    // Out for Pickup
  psc:  ORDER_STATUS.MANIFEST_GENERATED,    // Pickup Scheduled
  ppc:  ORDER_STATUS.ORDER_PACKED,          // Pickup Pending Confirmation
  mfg:  ORDER_STATUS.MANIFEST_GENERATED,    // Manifested
  mfd:  ORDER_STATUS.MANIFEST_GENERATED,    // Manifested
  manifest: ORDER_STATUS.MANIFEST_GENERATED,

  // In transit
  it:   ORDER_STATUS.AWB_ACTIVATED,         // In Transit
  mis:  ORDER_STATUS.AWB_ACTIVATED,         // Misrouted
  rit:  ORDER_STATUS.AWB_ACTIVATED,         // Re-routed in Transit

  // Out for delivery
  ofd:  ORDER_STATUS.DELIVERY_ATTEMPTED,    // Out for Delivery

  // Delivered
  dl:   ORDER_STATUS.DELIVERED,             // Delivered
  dlv:  ORDER_STATUS.DELIVERED,

  // Non-delivery / failure
  ndr:  ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED,
  uab:  ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED, // Undelivered, Attempting Back
  hld:  ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED, // On Hold
  exc:  ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED, // Exception
  lost: ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED,
  dam:  ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED, // Damaged

  // RTO flow
  rto:  ORDER_STATUS.RTO_IN_TRANSIT,
  rit_rto: ORDER_STATUS.RTO_IN_TRANSIT,
  rto_it:  ORDER_STATUS.RTO_IN_TRANSIT,
  ofd_rto: ORDER_STATUS.RTO_IN_TRANSIT,
  rtd:  ORDER_STATUS.RETURNED_TO_ORIGIN,    // Returned to Origin/Depot
  rdd:  ORDER_STATUS.RETURNED_TO_ORIGIN,

  // Cancelled
  cnl:  ORDER_STATUS.CANCELLED,
  cncl: ORDER_STATUS.CANCELLED,
};

const TERMINAL = new Set(['dl', 'dlv', 'rtd', 'rdd', 'cnl', 'cncl', 'lost']);

export function mapXbStatus(raw: string): OrderStatus {
  return MAP[String(raw).trim().toLowerCase()] ?? ORDER_STATUS.AWB_ACTIVATED;
}

export function isXbTerminal(raw: string): boolean {
  return TERMINAL.has(String(raw).trim().toLowerCase());
}
