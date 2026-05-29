export const DELIVERY_TYPES = ['b2b', 'b2c', 'sdd', 'ndd', 'hyperlocal', 'international'] as const;
export type DeliveryType = (typeof DELIVERY_TYPES)[number];

export const DELIVERY_TYPE_LABELS: Record<DeliveryType, string> = {
  b2b:           'B2B (Business to Business)',
  b2c:           'B2C (Business to Consumer)',
  sdd:           'SDD (Same Day Delivery)',
  ndd:           'NDD (Next Day Delivery)',
  hyperlocal:    'Hyperlocal',
  international: 'International',
};
