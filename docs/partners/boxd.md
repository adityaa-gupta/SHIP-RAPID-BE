# Boxdlogistics Integration

B2C-only courier adapter. Boxd is itself an aggregator (Xpressbees, Ekart, Delhivery, Bluedart…), so dispatch is a multi-step flow. Partner HTTP happens **only** inside `src/lib/couriers/boxd/BoxdAdapter.ts`.

See `features/14-boxd-integration.md` for the full design.

## Env
```
BOXD_BASE_URL=https://api.boxdlogistics.com
BOXD_API_TOKEN=            # or encrypted on the DeliveryPartner record (seed:boxd)
PARTNER_CREDENTIAL_ENCRYPTION_KEY=  # 32-byte base64 — encrypts partner creds
REDIS_URL=                # BullMQ (dispatch + tracking-sync). Without it, enqueue is a no-op.
```
Auth header on every call: `Authorization: Token <token>` (literal `Token`, not `Bearer`).

## Setup
```
npm install              # installs bullmq + ioredis
npm run seed:boxd        # upserts the Boxd DeliveryPartner (encrypts BOXD_API_TOKEN if set)
npm run worker           # runs the BullMQ workers (needs REDIS_URL)
```
Assign Boxd to a client: set `user.assignedDeliveryPartnerId` to the Boxd partner `_id` (auto routing).

## Flow
- **Admin sends an order** (main path): `GET /admin/orders/:id/dispatch-options` lists active partners for the order type with live serviceability/rates; `POST /admin/orders/:id/dispatch` `{ partnerId, courierId? }` books it. `dispatchingAt` on the order is an atomic claim that prevents double booking.
- **Dispatch** (`place-order-with-partner`): on B2C order creation for `auto` clients (needs `REDIS_URL`). Warehouse (lazy create) → create order (persist `partnerOrderId` before ship) → rate-calculator → try couriers in order (preferred list → cheapest, max 15) until one accepts (stops at once on a wallet-balance error); an explicit `courierId` is never substituted → ship (assigns AWB) → `MANIFEST_GENERATED`. Retryable failures (5xx/timeout) retried by BullMQ; non-retryable recorded in `order.dispatchError`.
- **Tracking** (`tracking-sync`, ~4h): one `GET /order/tracking/?awb_number=` per active shipment; walks `tracking_history`, dedupes on Boxd event `id` (`order_trackings.partnerEventId`), maps status, appends via `updateOrderStatus`.
- **Label** (`POST /admin/orders/:id/label`): fetch Boxd signed URL → download PDF → store in Supabase → `order.labelUrl` (our URL, not Boxd's expiring one).
- **Cancel** (`POST /admin/orders/:id/cancel`): also used by `PATCH .../status` and bulk update when the status is `CANCELLED`. Shipped → the courier cancels first (Boxd `cancel-shipment`, XpressBees `forwardcancellation`) and our status only changes if it confirms; `skipCourier: true` skips that call. Boxd has no API to cancel an unshipped order, and `cancel-shipment` puts the order back to `new`, so in both cases its id is kept in `leftoverBoxdOrderId` and shown to admins.
- **NDR**: adapter methods `getNdr/reattempt/updateAddress/updateMobile/requestRto` (no UI yet).

## Endpoints used
| Method | Path |
|---|---|
| POST | `/seller/v1/warehouse/create/` · GET `/seller/v1/warehouse/{id}/` |
| POST | `/seller/v1/order/create/` (also reverse, `is_reverse:true`) |
| GET  | `/seller/v1/rate-calculator/` |
| POST | `/seller/v1/order/ship/` (bulk-ship not used in v1) |
| GET  | `/seller/v1/order/tracking/?awb_number=` |
| POST | `/seller/v1/order/label/` · `/seller/v1/order/invoice/` (invoice = TODO stub) |
| POST | `/seller/v1/order/cancel-shipment/` |
| GET  | `/seller/v1/ndr/by-awbs/?awb_numbers=` + NDR action paths (see below) |

## Boxd → Ship-Rapid status map
Current enum is the 16-value operational workflow (no `picked_up`/`in_transit`/`out_for_delivery`/`exception`/`lost`), so the map is **coarse**; raw Boxd status is preserved in `order_trackings.partnerStatus`. See `boxdStatusMap.ts` and `features/14-boxd-integration.md §5`.

| Boxd | Mapped |
|---|---|
| shipped/ready_to_ship/manifested/pickup_scheduled/pickup_rescheduled/ofp | MANIFEST_GENERATED |
| picked_up | ORDER_SHIPPED |
| in_transit/misrouted | AWB_ACTIVATED |
| ofd | DELIVERY_ATTEMPTED |
| delivered/partial_delivered | DELIVERED |
| ndr/pickup_failed/lost/damaged/qc_failed/disposed_off | FAILED_DELIVERY_ATTEMPTED |
| rto/rto_in_transit/rto_ofd/rto_ndr | RTO_IN_TRANSIT |
| rto_delivered | RETURNED_TO_ORIGIN |
| cancel_requested/cancelled | CANCELLED |
| anything else | FAILED_DELIVERY_ATTEMPTED (raw preserved) |

## Tests
`npx tsx scripts/test-boxd.ts` — pure-logic checks (status map, crypto, phone-no-ISD, courier selection, payload mapping, non-B2C guard, NDR success-flag judging). No network/token/Redis/DB.

## Open questions (TODO — confirm with Boxd before prod)
1. **NDR action URLs** are inconsistent across Boxd docs — kept as constants in `BoxdAdapter.NDR_PATHS`:
   - reattempt `/seller/v1/ndr-action/reattempt/`
   - address update `/api/v1/ndr/ndr-action/address_update/`
   - generic `/seller/v1/ndr/{action}/`
   NDR **success is judged on `success === true`** (+ `courier_response.success`), never HTTP status or `detail` text.
2. Does `bulk-ship` return per-order AWBs? (not used in v1)
3. Does Boxd support status **webhooks**? (would replace 4h polling — cheaper)
4. Pre-pickup void distinct from `cancel-shipment`?
5. Duplicate `order_number` — rejected or silently accepted? (test in sandbox)
6. **Status model:** coarse mapping (current) vs re-adding `PICKED_UP/IN_TRANSIT/OUT_FOR_DELIVERY/EXCEPTION/LOST` to the enum for 1:1 fidelity.
7. Invoice/manifest adapter methods are TODO stubs (those concepts don't exist in the repo yet).

⚠️ The Postman collection contains a **live token** — never copy it into code, tests, fixtures, or commits.
