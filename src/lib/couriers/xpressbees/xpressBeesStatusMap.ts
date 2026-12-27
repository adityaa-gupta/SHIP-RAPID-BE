import { ORDER_STATUS, OrderStatus } from '../../../constants/order';

// XpressBees status code → Ship-Rapid 16-value operational enum.
// The raw code is always preserved in order_trackings.partnerStatus.
//
// Only DRC, OFP and PND have been seen in live replies so far. The other codes are
// unconfirmed, so an unlisted code falls back to its description, and if that is
// unclear too the order's status is left alone (the event still shows in the timeline).
const MAP: Record<string, OrderStatus> = {
  // Before pickup
  drc:  ORDER_STATUS.MANIFEST_GENERATED,    // Data Received
  ofp:  ORDER_STATUS.MANIFEST_GENERATED,    // Out for Pickup
  pnd:  ORDER_STATUS.MANIFEST_GENERATED,    // Pickup Not Done
  psc:  ORDER_STATUS.MANIFEST_GENERATED,    // Pickup Scheduled

  // Picked up
  pud:  ORDER_STATUS.ORDER_SHIPPED,
  pkd:  ORDER_STATUS.ORDER_SHIPPED,

  // In transit
  it:   ORDER_STATUS.AWB_ACTIVATED,
  rad:  ORDER_STATUS.AWB_ACTIVATED,         // Reached at Destination

  // Delivery
  ofd:  ORDER_STATUS.DELIVERY_ATTEMPTED,    // Out for Delivery
  dlvd: ORDER_STATUS.DELIVERED,
  ud:   ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED, // Undelivered
  lost: ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED,

  // Return to origin
  rton:      ORDER_STATUS.RTO_IN_TRANSIT,   // RTO Notified
  rto:       ORDER_STATUS.RTO_IN_TRANSIT,
  'rto-it':  ORDER_STATUS.RTO_IN_TRANSIT,
  rao:       ORDER_STATUS.RTO_IN_TRANSIT,   // Reached at Origin
  'rto-ofd': ORDER_STATUS.RTO_IN_TRANSIT,
  rtu:       ORDER_STATUS.RTO_IN_TRANSIT,   // RTO Undelivered
  rtd:       ORDER_STATUS.RETURNED_TO_ORIGIN,
};

// Order matters: return and "not/un-" wording must win over the plain words inside it.
const BY_DESCRIPTION: Array<[RegExp, OrderStatus]> = [
  [/^(rto|return)(?!.*\bnot\b).*\bdelivered\b/i,           ORDER_STATUS.RETURNED_TO_ORIGIN],
  [/\brto\b|return to origin/i,              ORDER_STATUS.RTO_IN_TRANSIT],
  [/undelivered|not delivered/i,              ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED],
  [/^(shipment )?delivered$/i,                ORDER_STATUS.DELIVERED],
  [/^out for delivery$/i,                     ORDER_STATUS.DELIVERY_ATTEMPTED],
  [/^(shipment )?in[ -]?transit$/i,           ORDER_STATUS.AWB_ACTIVATED],
  [/^(shipment )?picked( up)?$|^pickup done$/i, ORDER_STATUS.ORDER_SHIPPED],
];

export function mapXbStatus(code: string, description = ''): OrderStatus | null {
  return MAP[code.trim().toLowerCase()]
    ?? BY_DESCRIPTION.find(([re]) => re.test(description.trim()))?.[1]
    ?? null;
}
