// Operational / fulfilment workflow. Admin-driven; free transitions with history.
// Ordered as the intended pipeline (used for the status funnel + FE dropdown).
export const ORDER_STATUS = {
  NEW_ORDER:                 'NEW_ORDER',
  PENDING_COD_CONFIRMATION:  'PENDING_COD_CONFIRMATION',
  COD_ORDER_CONFIRMED:       'COD_ORDER_CONFIRMED',
  VERIFICATION_PENDING:      'VERIFICATION_PENDING',
  QC_ACCEPTED:               'QC_ACCEPTED',
  ORDER_PACKED:              'ORDER_PACKED',
  INVOICES_PRINTED:          'INVOICES_PRINTED',
  MANIFEST_GENERATED:        'MANIFEST_GENERATED',
  ORDER_SHIPPED:             'ORDER_SHIPPED',
  AWB_ACTIVATED:             'AWB_ACTIVATED',
  DELIVERY_ATTEMPTED:        'DELIVERY_ATTEMPTED',
  DELIVERED:                 'DELIVERED',
  FAILED_DELIVERY_ATTEMPTED: 'FAILED_DELIVERY_ATTEMPTED',
  RTO_IN_TRANSIT:            'RTO_IN_TRANSIT',
  RETURNED_TO_ORIGIN:        'RETURNED_TO_ORIGIN',
  CANCELLED:                 'CANCELLED',
} as const;

// Pipeline order — used for the status funnel report and the FE status dropdown.
export const ORDER_STATUS_ORDER = [
  ORDER_STATUS.NEW_ORDER,
  ORDER_STATUS.PENDING_COD_CONFIRMATION,
  ORDER_STATUS.COD_ORDER_CONFIRMED,
  ORDER_STATUS.VERIFICATION_PENDING,
  ORDER_STATUS.QC_ACCEPTED,
  ORDER_STATUS.ORDER_PACKED,
  ORDER_STATUS.INVOICES_PRINTED,
  ORDER_STATUS.MANIFEST_GENERATED,
  ORDER_STATUS.ORDER_SHIPPED,
  ORDER_STATUS.AWB_ACTIVATED,
  ORDER_STATUS.DELIVERY_ATTEMPTED,
  ORDER_STATUS.DELIVERED,
  ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED,
  ORDER_STATUS.RTO_IN_TRANSIT,
  ORDER_STATUS.RETURNED_TO_ORIGIN,
  ORDER_STATUS.CANCELLED,
] as const;

// Semantic groupings for reports/KPIs.
export const ORDER_STATUS_GROUPS = {
  DELIVERED:  [ORDER_STATUS.DELIVERED] as string[],
  RTO:        [ORDER_STATUS.FAILED_DELIVERY_ATTEMPTED, ORDER_STATUS.RTO_IN_TRANSIT, ORDER_STATUS.RETURNED_TO_ORIGIN] as string[],
  IN_TRANSIT: [
    ORDER_STATUS.COD_ORDER_CONFIRMED,
    ORDER_STATUS.VERIFICATION_PENDING,
    ORDER_STATUS.QC_ACCEPTED,
    ORDER_STATUS.ORDER_PACKED,
    ORDER_STATUS.INVOICES_PRINTED,
    ORDER_STATUS.MANIFEST_GENERATED,
    ORDER_STATUS.ORDER_SHIPPED,
    ORDER_STATUS.AWB_ACTIVATED,
    ORDER_STATUS.DELIVERY_ATTEMPTED,
  ] as string[],
  EXCEPTION:  [ORDER_STATUS.CANCELLED] as string[],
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
