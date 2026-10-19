import { ORDER_STATUS, OrderStatus } from '../../../constants/order';

// Boxd status → Ship-Rapid's current 16-value operational enum.
// NOTE: the current enum has no picked_up / in_transit / out_for_delivery /
// exception / lost states, so this map is intentionally coarse — the raw Boxd
// status is always preserved in order_trackings.partnerStatus. See
// features/14-boxd-integration.md §5 (Open Q6 to re-add courier states).

const MAP: Record<string, OrderStatus> = {
  // pre-pickup / manifested
  shipped:            ORDER_STATUS.MANIFEST_GENERATED,
  ready_to_ship:      ORDER_STATUS.MANIFEST_GENERATED,
  manifested:         ORDER_STATUS.MANIFEST_GENERATED,
  pickup_scheduled:   ORDER_STATUS.MANIFEST_GENERATED,
  pickup_rescheduled: ORDER_STATUS.MANIFEST_GENERATED,
  ofp:                ORDER_STATUS.MANIFEST_GENERATED,

  // in motion
  picked_up:          ORDER_STATUS.ORDER_SHIPPED,
  in_transit:         ORDER_STATUS.AWB_ACTIVATED,
  misrouted:          ORDER_STATUS.AWB_ACTIVATED,
  ofd:                ORDER_STATUS.DELIVERY_ATTEMPTED,

  // delivery outcomes
  delivered:          ORDER_STATUS.DELIVERED,
  partial_delivered:  ORDER_STATUS.DELIVERED,
  ndr:                ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED,
  pickup_failed:      ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED,

  // RTO flow
  rto:                ORDER_STATUS.RTO_IN_TRANSIT,
  rto_in_transit:     ORDER_STATUS.RTO_IN_TRANSIT,
  rto_ofd:            ORDER_STATUS.RTO_IN_TRANSIT,
  rto_ndr:            ORDER_STATUS.RTO_IN_TRANSIT,
  rto_delivered:      ORDER_STATUS.RETURNED_TO_ORIGIN,

  // terminal / exceptions
  cancel_requested:   ORDER_STATUS.CANCELLED,
  cancelled:          ORDER_STATUS.CANCELLED,
  lost:               ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED,
  damaged:            ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED,
  qc_failed:          ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED,
  disposed_off:       ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED,
};

// Boxd statuses from which we stop polling (terminal for sync purposes).
const TERMINAL = new Set(['delivered', 'rto_delivered', 'cancelled', 'lost', 'disposed_off']);

/** Map a raw Boxd status to our enum. Unknown → FAILED_DELIVERY_ATTEMPTED (raw preserved by caller). */
export function mapBoxdStatus(raw: string): OrderStatus {
  return MAP[String(raw).trim().toLowerCase()] ?? ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED;
}

export function isBoxdTerminal(raw: string): boolean {
  return TERMINAL.has(String(raw).trim().toLowerCase());
}
