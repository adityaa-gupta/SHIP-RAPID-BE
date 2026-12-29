/**
 * Every action in the admin panel, grouped as shown on the role editor.
 * This is the single source of truth: the FE reads it from GET /admin/roles/permissions.
 * `requires` lists permissions an action can't work without — they are added automatically on save.
 *
 * Managing roles and team members is deliberately NOT here: it is super-admin only,
 * otherwise someone could grant themselves more access.
 */
export const PERMISSION_GROUPS = [
  { key: 'dashboard', label: 'Dashboard', permissions: [
    { key: 'dashboard.view', label: 'View dashboard and reports' },
  ] },
  { key: 'orders', label: 'Orders', permissions: [
    { key: 'orders.view',          label: 'View orders and tracking' },
    { key: 'orders.create',        label: 'Place orders for clients (single, bulk, international)', requires: ['orders.view', 'clients.view'] },
    { key: 'orders.update_status', label: 'Update order status (single and bulk)', requires: ['orders.view'] },
    { key: 'orders.dispatch',      label: 'Send orders to a delivery partner', requires: ['orders.view'] },
    { key: 'orders.cancel',        label: 'Cancel orders and shipments', requires: ['orders.view'] },
    { key: 'orders.export',        label: 'Export orders', requires: ['orders.view'] },
  ] },
  { key: 'clients', label: 'End-Clients', permissions: [
    { key: 'clients.view',             label: 'View clients' },
    { key: 'clients.create',           label: 'Create and invite clients', requires: ['clients.view'] },
    { key: 'clients.update',           label: 'Edit, enable and disable clients', requires: ['clients.view'] },
    { key: 'clients.assign_rate_card', label: 'Assign rate cards to clients', requires: ['clients.view', 'rate_cards.view'] },
    { key: 'clients.export',           label: 'Export clients', requires: ['clients.view'] },
  ] },
  { key: 'kyc', label: 'KYC', permissions: [
    { key: 'kyc.view',   label: 'View KYC details and documents', requires: ['clients.view'] },
    { key: 'kyc.review', label: 'Approve, reject or hold KYC', requires: ['kyc.view'] },
  ] },
  { key: 'delivery_partners', label: 'Delivery Partners', permissions: [
    { key: 'delivery_partners.view',   label: 'View delivery partners' },
    { key: 'delivery_partners.create', label: 'Add delivery partners', requires: ['delivery_partners.view'] },
    { key: 'delivery_partners.update', label: 'Edit, activate and deactivate partners', requires: ['delivery_partners.view'] },
    { key: 'delivery_partners.delete', label: 'Delete delivery partners', requires: ['delivery_partners.view'] },
  ] },
  { key: 'delivery_types', label: 'Delivery Types', permissions: [
    { key: 'delivery_types.view',   label: 'View delivery types and pincodes' },
    { key: 'delivery_types.update', label: 'Edit, activate and deactivate delivery types', requires: ['delivery_types.view'] },
    { key: 'pincodes.create',       label: 'Add pincodes', requires: ['delivery_types.view'] },
    { key: 'pincodes.update',       label: 'Edit pincodes', requires: ['delivery_types.view'] },
    { key: 'pincodes.delete',       label: 'Remove pincodes', requires: ['delivery_types.view'] },
  ] },
  { key: 'rate_cards', label: 'Rate Cards', permissions: [
    { key: 'rate_cards.view',   label: 'View rate cards' },
    { key: 'rate_cards.create', label: 'Create rate cards', requires: ['rate_cards.view'] },
    { key: 'rate_cards.update', label: 'Edit rate cards and zones', requires: ['rate_cards.view'] },
    { key: 'rate_cards.delete', label: 'Delete rate cards', requires: ['rate_cards.view'] },
  ] },
  { key: 'intl_rate_cards', label: 'International Rate Cards', permissions: [
    { key: 'intl_rate_cards.view',   label: 'View international rate cards' },
    { key: 'intl_rate_cards.create', label: 'Create international rate cards', requires: ['intl_rate_cards.view'] },
    { key: 'intl_rate_cards.update', label: 'Edit, activate and deactivate international rate cards', requires: ['intl_rate_cards.view'] },
    { key: 'intl_rate_cards.delete', label: 'Delete international rate cards', requires: ['intl_rate_cards.view'] },
  ] },
  { key: 'oda', label: 'International ODA', permissions: [
    { key: 'oda.view',   label: 'View ODA locations' },
    { key: 'oda.create', label: 'Add ODA locations', requires: ['oda.view'] },
    { key: 'oda.delete', label: 'Delete ODA locations', requires: ['oda.view'] },
  ] },
  { key: 'audit_logs', label: 'Activity Log', permissions: [
    { key: 'audit_logs.view', label: 'View activity history' },
  ] },
] as const;

export type Permission = (typeof PERMISSION_GROUPS)[number]['permissions'][number]['key'];

interface PermissionDef { key: Permission; label: string; requires?: readonly Permission[] }

const DEFS = new Map<string, PermissionDef>(
  PERMISSION_GROUPS.flatMap((g) => (g.permissions as readonly PermissionDef[]).map((p) => [p.key, p] as const)),
);

export const ALL_PERMISSIONS = [...DEFS.keys()] as Permission[];

export const isPermission = (key: string): key is Permission => DEFS.has(key);

export const permissionLabel = (key: Permission): string => DEFS.get(key)!.label;

/** The given permissions plus everything they depend on, in catalogue order. */
export function withRequired(keys: readonly Permission[]): Permission[] {
  const out = new Set<Permission>();
  const add = (key: Permission): void => {
    if (out.has(key)) return;
    out.add(key);
    DEFS.get(key)?.requires?.forEach(add);
  };
  keys.forEach(add);
  return ALL_PERMISSIONS.filter((k) => out.has(k));
}
