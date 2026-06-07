export const ORDER_STATUS = {
  CREATED:          'created',
  MANIFESTED:       'manifested',
  PICKED_UP:        'picked_up',
  IN_TRANSIT:       'in_transit',
  OUT_FOR_DELIVERY: 'out_for_delivery',
  DELIVERED:        'delivered',
  RTO_INITIATED:    'rto_initiated',
  RTO_IN_TRANSIT:   'rto_in_transit',
  RTO_DELIVERED:    'rto_delivered',
  CANCELLED:        'cancelled',
  LOST:             'lost',
  EXCEPTION:        'exception',
} as const;

export const PAYMENT_MODE = {
  COD:     'cod',
  PREPAID: 'prepaid',
} as const;

export const SHIPMENT_TYPE = {
  FORWARD: 'forward',
  REVERSE: 'reverse',
} as const;

export const TRACKING_SOURCE = {
  SYSTEM:       'system',        // bootstrap on order creation
  PARTNER_SYNC: 'partner_sync',  // BullMQ poll job (M3)
  ADMIN:        'admin',         // manual override
  WEBHOOK:      'webhook',       // reserved for partner push webhooks
} as const;

export type OrderStatus    = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];
export type PaymentMode    = (typeof PAYMENT_MODE)[keyof typeof PAYMENT_MODE];
export type ShipmentType   = (typeof SHIPMENT_TYPE)[keyof typeof SHIPMENT_TYPE];
export type TrackingSource = (typeof TRACKING_SOURCE)[keyof typeof TRACKING_SOURCE];
