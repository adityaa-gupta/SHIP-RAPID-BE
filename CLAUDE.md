# Backend: ship-rapid-be

Node.js + Express 5 + TypeScript (strict, CommonJS output). Read the root `../CLAUDE.md` first for project-wide context and rate card / pincode system details.

---

## Language & Module System

- **TypeScript** strict mode. ES module imports (`import`/`export`) compiled to CommonJS via `tsc`.
- Dev: `npm run dev` (nodemon + tsx, hot-reload on `.ts` changes)
- Production: `npm run build` → `dist/`, then `npm start`
- Entry point: `src/server.ts`

---

## Folder Structure

```
src/
├── server.ts
├── constants/
│   ├── auth.ts              # Cookie names, token expiry
│   ├── auditActions.ts      # AUDIT_ACTIONS const — all admin action strings
│   ├── deliveryTypes.ts     # DELIVERY_TYPES array + DeliveryType type
│   ├── kyc.ts               # KYC status/document constants
│   ├── order.ts             # ORDER_STATUS (16-value workflow), ORDER_STATUS_ORDER, ORDER_STATUS_GROUPS, PAYMENT_MODE, SHIPMENT_TYPE, TRACKING_SOURCE
│   ├── internationalRates.ts # INTL_PARTNERS, billing/charge types, fuel/GST defaults
│   ├── roles.ts             # ROLES const + Role type
│   └── status.ts            # STATUS const + UserStatus type
├── controllers/
│   ├── auditLogController.ts
│   ├── authController.ts
│   ├── clientController.ts
│   ├── deliveryTypeController.ts
│   ├── kycController.ts
│   ├── orderController.ts
│   ├── pincodeController.ts
│   ├── rateCardController.ts
│   ├── reportController.ts
│   └── userController.ts
├── helpers/
│   ├── authHelper.ts        # hashPassword, comparePassword, generateTokens
│   └── responseHelper.ts    # successResponse, errorResponse
├── lib/
│   ├── AppError.ts          # Typed error class
│   ├── csvHelper.ts         # toCsv() — formats order list as CSV
│   ├── emailTemplates.ts    # HTML email template functions (invite, reset-password)
│   ├── freightCalculator.ts # calculateFreight(input, rateCard) → FreightBreakdown
│   ├── mailer.ts            # sendMail() via Amazon SES
│   ├── pincodeZone.ts       # B2B pincode → zone lookup (3-digit then 2-digit prefix)
│   ├── QueryBuilder.ts      # Fluent pagination/filtering/sorting for Mongoose
│   └── storage.ts           # Supabase Storage client (KYC doc uploads)
├── middlewares/
│   ├── authMiddleware.ts    # requireAuth, requireRole(role)
│   ├── loggerMiddleware.ts  # Request logger
│   └── uploadMiddleware.ts  # Multer + Supabase upload middleware
├── models/
│   ├── auditLogModel.ts
│   ├── b2cServiceabilityModel.ts
│   ├── deliveryTypeModel.ts       # DeliveryType metadata (name, key, isActive)
│   ├── deliveryTypePincodeModel.ts # Per-pincode serviceability (FM/LM, prepaid/cod)
│   ├── kycModel.ts
│   ├── orderModel.ts
│   ├── orderTrackingModel.ts      # IOrderTracking — one row per status transition
│   ├── pincodeModel.ts            # Master pincode data (state, city, district)
│   ├── rateCardModel.ts           # IRateCard, IZone (incl. greenTax flag), DEFAULT_B2B_ZONE_MATRIX
│   └── userModel.ts
├── routes/
│   ├── auditLogRoutes.ts
│   ├── authRoutes.ts
│   ├── clientRoutes.ts
│   ├── deliveryTypeRoutes.ts
│   ├── kycRoutes.ts
│   ├── orderRoutes.ts
│   ├── pincodeRoutes.ts
│   ├── rateCardRoutes.ts
│   ├── reportRoutes.ts
│   └── userRoutes.ts
├── services/
│   ├── auditLogService.ts
│   ├── authService.ts
│   ├── clientService.ts
│   ├── deliveryTypeService.ts
│   ├── kycService.ts
│   ├── orderService.ts       # createOrder, bulk, estimateRate, serviceablePincodes, getOrderById, getOrderByNumber, updateOrderStatus, bootstrapTracking
│   ├── orderTrackingService.ts # Singleton: recordEvent (only writer), listForOrder
│   ├── rateCardService.ts
│   ├── reportService.ts
│   └── userService.ts
├── types/
│   ├── express.d.ts          # Augments Request with req.user: { id, role }
│   └── env.d.ts              # Types all process.env variables
└── validators/
    ├── authValidator.ts
    ├── clientValidator.ts
    ├── deliveryTypeValidator.ts  # updatePincodeSchema + UpdatePincodeInput
    ├── kycValidator.ts
    ├── orderValidator.ts         # createOrderSchema, bulkOrderRowSchema, estimateRateSchema, updateOrderStatusSchema (L/W/H now mandatory)
    ├── rateCardValidator.ts
    └── userValidator.ts (if present)

scripts/
├── seed-rate-card.ts            # Upserts Default B2B + Default B2C rate cards; run with npx tsx
└── backfill-order-tracking.ts   # Synthesises a 'created' tracking row for any order missing history. Idempotent.
```

---

## API Conventions

**Base path:** `/api/v1/`

**Response envelope:**
```ts
successResponse(res, data, meta = null, statusCode = 200)
// → { success: true, data, meta, error: null }

errorResponse(res, errorCode, message, details = null, statusCode = 400)
// → { success: false, data: null, meta: null, error: { code, message, details } }
```

**Error codes:** `VALIDATION_FAILED`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `INTERNAL_SERVER_ERROR`, `KYC_NOT_APPROVED`, `PARTNER_API_FAILED`, `RATE_CARD_MISSING`, `BULK_FILE_INVALID`

**Pagination:** `?page=1&limit=20&sort=-createdAt` → meta: `{ page, limit, total, totalPages }`

---

## Controller Pattern

```ts
export const handlerName = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      errorResponse(res, 'VALIDATION_FAILED', 'Invalid input data', result.error.format(), 400);
      return;
    }
    const data = await someService.doThing(result.data);
    successResponse(res, data);
  } catch (error) {
    if (error instanceof AppError) {
      errorResponse(res, error.code, error.message, null, error.statusCode);
      return;
    }
    console.error('handlerName error:', error);
    errorResponse(res, 'INTERNAL_SERVER_ERROR', 'An unexpected error occurred', null, 500);
  }
};
```

Never query MongoDB from a controller. All DB access goes through the service layer.

---

## Service Pattern

Services are classes exported as singletons. Throw `AppError` — controllers catch it:

```ts
throw AppError.badRequest('Pickup pincode 400001 is not serviceable for B2B');
throw AppError.notFound('Order');
throw AppError.conflict('Rate card name already exists');
throw AppError.unauthorized();
throw new AppError('RATE_CARD_MISSING', 'No rate card found for b2b', 400);
```

Static factories: `.badRequest()`, `.unauthorized()`, `.forbidden()`, `.notFound()`, `.conflict()`

---

## Validation Pattern

- Zod schemas in `validators/`. Always use `.safeParse()` at controller boundary.
- **Excel empty-string fix:** optional fields with format constraints (email, phone regex, enum) must use `z.preprocess(v => v === '' ? undefined : v, ...)` because Excel sends `''` for blank cells, not `undefined`.
- Schema field names in `bulkOrderRowSchema` use snake_case (matching Excel columns); single order schemas use camelCase (matching JSON body).

---

## Freight Calculator (`src/lib/freightCalculator.ts`)

```ts
calculateFreight(input: FreightInput, rateCard: IRateCard): FreightBreakdown
```

**FreightInput:**
- `pickupPincode`, `deliveryPincode`, `weightGrams`
- `lengthCm`, `widthCm`, `heightCm` — now mandatory at the API boundary (Zod validators enforce `.positive()`); the calculator itself still tolerates them being absent
- `orderAmount?`, `paymentMode?`, `codAmount?`
- `shipmentType?`, `qcRequired?` — drives RVP and QC charges (B2C reverse)
- `deliveryCity?`, `deliveryState?` — required for B2C zone resolution

**FreightBreakdown fields:** `rateCardName`, `originZone`, `destZone`, `deadWeightKg`, `volWeightKg`, `chargeableWeightKg`, `billedWeightKg` (chargeable rounded up to slab for B2C; = chargeable for B2B), `baseRate`, `baseFreight`, `fuelSurcharge`, `hpJkNeSurcharge`, `minFreightApplied`, `docketCharges`, `fov`, `greenTax`, `codCharge`, `rvpCharge`, `qcCharge`, `subtotalBeforeGst`, `gst`, `total`

**B2B zone resolution:** `getZoneForPincode(pincode)` in `pincodeZone.ts` — looks up 3-digit then 2-digit prefix in a compiled map of ~20k pincodes. Returns `{ zone, surcharge }`.

**B2C zone resolution:** `getB2CZone(city, state, zones[])` — checks `cityOverrides[]` first, then `states[]`, defaults to `'D'`.

**FSC rule:** `fuelSurcharge = baseFreight × (fuelSurchargePercent / 100)` — calculated before adding any other charges to the running subtotal.

**GST rule:** Applied LAST — `gst = subtotalBeforeGst × (gstPercent / 100)`. `total = Math.round(subtotalBeforeGst + gst)`.

**B2C chargeable weight rule:** `calcB2CSlab` takes `chargeableWeightKg * 1000`, NOT raw `weightGrams`. A 3.2 kg / 4.8 kg-vol shipment correctly hits the 5 kg slab.

**Green tax rule:** Only applies when origin zone OR destination zone has `IZone.greenTax === true`. For B2C the destination zone alone is enough.

**COD min rule:** Applied whenever `paymentMode === 'cod'`, even if `codAmount = 0` — the `max(codChargeMin, codValue × percent%)` formula naturally produces the minimum. Order creation rejects `codAmount <= 0` for COD orders separately; the calculator does not.

---

## Rate Card Model (`src/models/rateCardModel.ts`)

**Key interfaces:**
```ts
interface IZone {
  name:          string;    // e.g. 'N1', 'A'
  label:         string;    // human-readable
  states:        string[];  // matched against pincodes collection
  cityOverrides: string[];  // checked before states
  surcharge:     boolean;   // true = HP/JK/NE surcharge applies
  greenTax:      boolean;   // true = green tax applies when this zone is origin or destination
}

interface IRateCard extends Document {
  rateCardType:   DeliveryType;  // 'b2b' | 'b2c' | ...
  zones:          IZone[];
  zoneMatrix:     Record<string, Record<string, number>>;  // Mixed schema type
  codChargeType:  'flat' | 'percent';
  codChargeValue: number;
  codChargeMin?:  number;
  codChargeMax?:  number;
  rtoPercent:     number;
  fuelSurchargePercent?: number;
  docketCharges?:        number;
  fovPercent?:           number;
  fovMin?:               number;
  greenTaxPerKg?:        number;
  greenTaxMin?:          number;
  hpJkNeSurcharge?:      number;
  minFreightPerDocket?:  number;
  gstPercent?:           number;
  oda1PerKg?:            number;   oda1Min?:       number;
  demurragePerKg?:       number;   demurrageMin?:  number;
  rvpBaseFee?:           number;   // B2C reverse: forwardFreight + rvpBaseFee vs forwardFreight × rtoPercent%
  qcChargeFlat?:         number;   // B2C reverse with qcRequired
  isDefault:     boolean;     // true on seeded cards; used by getRateCardForClient fallback
  courierId?:    ObjectId;    // null = default platform card
  endClientId?:  ObjectId;    // null = applies to all clients
  deletedAt:     Date | null;
}
```

`DEFAULT_B2B_ZONE_MATRIX` exported from `rateCardModel.ts` — the seeded 14×14 rate matrix.

---

## International Rate Cards (`src/models/internationalRateCardModel.ts`)

Separate collection from domestic `IRateCard` — international is priced per **partner** (UPS/FedEx/DHL/GPX/Aramex), by **country → zone → product → weight-slab**, with effective dating.

- **Model:** `InternationalRateCard` (partner, `zones[]` country→zone, `products[]`, `weightSlabs[]`, `rateMatrix[product][zone][slabKey]`, surcharge rules, `allInclusive`, `effectiveFrom/To`) + `InternationalOdaPincode` (ODA master).
- **Calculator:** `lib/internationalFreightCalculator.ts` — pure 14-step calc (FSC on base only, GST last, DHL-only GoGreen, USA-only inbound; all-inclusive cards skip FSC/GST). `lib/intlZoneResolver.ts` resolves country→zone with cross-partner name canonicalization + fallback zone.
- **Service:** `internationalRateCardService.ts` — CRUD + audit, `getActiveCardsForDate`, `quoteAll` (compare-then-select: prices every applicable card, ranked cheapest-first, `unpriced[]` with reasons), `listServiceableCountries`. `internationalOdaService.ts` for ODA.
- **Routes:** admin CRUD under `/admin/international-rate-cards`, ODA under `/admin/international-oda`, and shared quotes/countries under `/international/quotes` + `/international/countries` (client + admin).
- **Importers:** `scripts/seed-intl-{ups,fedex,gpx-uk}.ts` (idempotent) parse the supplied XLSX tariff sheets; `npm run seed:intl-all`.
- **Order:** international bookings persist `selectedRateCardId`/`selectedPartner`/`selectedProduct` + the quote total on `estimatedFreight`; `submitInternationalOrder` re-checks the selected card is still active/in-window (drift guard).

See `features/13-international-rate-cards.md`.

---

## Pincode Serviceability (`src/models/deliveryTypePincodeModel.ts`)

```ts
interface IDeliveryTypePincode {
  deliveryTypeKey: string;
  pincode:         string;
  state:           string;
  city:            string;
  district:        string;  // ← use this for display, not city (city = "Divreportingcircle" bug)
  isActive:        boolean;
  serviceability:  'FM + LM' | 'FM Only' | 'LM Only';  // default 'FM + LM'
  prepaid:         boolean;  // default true
  cod:             boolean;  // default false
  fmCenter:        string;
  lmCenter:        string;
  deletedAt:       Date | null;
}
```

**Validation helper in `orderService.ts`:**
```ts
// checkPincodeRules(deliveryTypeKey, pickupPincode, pickupRec, deliveryPincode, deliveryRec, paymentMode, codAmount)
// Returns string (error) or null (valid)
// Called in: createOrder, createOrderForClient, bulkCreateOrders, adminBulkCreateOrders
```

**fetchPincode cache:** `bulkCreate*` methods pass a `Map<string, PincodeRecord>` cache keyed by `deliveryType:pincode` to avoid repeated DB hits across rows.

---

## Order Service (`src/services/orderService.ts`)

Key methods:
- `createOrder(endClientId, data)` — validates pincodes → calculates freight → saves order → **bootstraps tracking**
- `createOrderForClient(adminId, data)` — same + verifies client exists → bootstraps tracking
- `bulkCreateOrders(endClientId, rows)` — per-row pincode check + freight calc (with caches) → bootstraps tracking per row
- `adminBulkCreateOrders(adminId, endClientId, rows)` — same with admin attribution → bootstraps per row
- `estimateRate(endClientId, orderType, input)` — rate estimate without saving order
- `searchServiceablePincodes(key, search, limit, context?, paymentMode?)` — typeahead search with FM/LM + payment mode filtering + `$exists: false` legacy fallback
- `getOrderById(orderId, { endClientId?, populateChangedBy? })` — returns `{ order, tracking }`. Client scope passes `endClientId`; admin passes `populateChangedBy: true`.
- `getOrderByNumber(orderNumber, endClientId)` — client-scoped lookup by `SHL-NNNNN`. 404 if not owned by caller.
- `updateOrderStatus(orderId, newStatus, { source, partnerStatus?, changedBy?, note? })` — **single writer** for post-creation status changes. Idempotent (throws `CONFLICT` if `newStatus === current.status`). Rejects `source: 'system'` (reserved for bootstrap). For `source: 'admin'` writes an `ORDER_STATUS_UPDATED` audit log entry.

**Bootstrap tracking:** private helper `bootstrapTracking(orderId)` appends `{ status: 'NEW_ORDER', source: 'system' }` immediately after every `Order.create`.

**Order status enum:** admin-driven 16-value operational workflow (`NEW_ORDER` → … → `DELIVERED` | `CANCELLED`) in `constants/order.ts`. Free transitions with history; `updateOrderStatus` is the single writer. `ORDER_STATUS_GROUPS` maps statuses into report buckets (`DELIVERED`/`RTO`/`IN_TRANSIT`/`EXCEPTION`). Migrate existing rows with `npm run migrate:order-status`. See root `CLAUDE.md` for the full pipeline.

**Rate card lookup:** `getRateCardForClient(clientId, orderType)` — checks client's `rateCardAssignments` map first, falls back to `RateCard.findOne({ rateCardType, isDefault: true, isActive: true, deletedAt: null })`. Falling back via `isDefault` is more explicit than the old `endClientId: null` approach and survives deactivation of the assigned card.

**Bulk response:** `BulkCreatedEntry` includes `{ row, orderNumber, recipientName, deliveryPincode, deliveryCity, deliveryState, deliveryType, paymentMode, codAmount, weightGrams, originZone, destZone, estimatedFreight }` — used by FE to build freight invoice XLSX.

---

## Order Tracking Service (`src/services/orderTrackingService.ts`)

Singleton with two methods. Should be called ONLY from `orderService` (never from controllers, never directly from M3 partner-sync code — that job calls `orderService.updateOrderStatus`).

- `recordEvent(input)` — single writer for `OrderTracking` collection
- `listForOrder(orderId, { populateChangedBy? })` — newest first, optionally populates the `changedBy` user

**Model:** `IOrderTracking { orderId, status, partnerStatus, source, changedBy, note, createdAt, updatedAt }`. Sources: `'system' | 'partner_sync' | 'admin' | 'webhook'` (constants in `src/constants/order.ts` as `TRACKING_SOURCE`).

**Tracking rows are immutable.** No `deletedAt`. Mistakes are corrected by appending a new event.

---

## Order Endpoints

| Method | Path | Handler | Auth |
|--------|------|---------|------|
| GET    | `/orders` | `listMyOrders` | end-client |
| POST   | `/orders` | `createOrder` | end-client |
| POST   | `/orders/bulk` | `bulkCreateOrders` | end-client |
| POST   | `/orders/estimate-rate` | `estimateRate` | end-client |
| GET    | `/orders/serviceable-pincodes` | `getServiceablePincodes` | end-client |
| GET    | `/orders/track/:orderNumber` | `trackMyOrder` | end-client — returns `{ order, tracking }` |
| GET    | `/orders/:id` | `getMyOrder` | end-client — returns `{ order, tracking }` |
| GET    | `/admin/orders` | `adminListOrders` | admin |
| POST   | `/admin/orders` | `adminCreateOrder` | admin |
| POST   | `/admin/orders/bulk` | `adminBulkCreateOrders` | admin |
| POST   | `/admin/orders/estimate-rate` | `estimateRate` | admin |
| GET    | `/admin/orders/serviceable-pincodes` | `getServiceablePincodes` | admin |
| GET    | `/admin/orders/export` | `adminExportOrders` | admin |
| GET    | `/admin/orders/:id` | `adminGetOrder` | admin — returns `{ order, tracking }` with populated `changedBy` |
| GET    | `/admin/orders/:id/dispatch-options` | `adminGetDispatchOptions` | admin — partners for this order with live rates |
| POST   | `/admin/orders/:id/dispatch` | `adminDispatchOrder` | admin — body `{ partnerId, courierId? }`; books a real shipment |
| POST   | `/admin/orders/:id/refresh-tracking` | `adminRefreshTracking` | admin — pulls new courier events; returns `{ newEvents, statusChanged }` |
| PATCH  | `/admin/orders/:id/status` | `adminUpdateOrderStatus` | admin — body `{ status, note }` |

**Route ordering matters:** `track/:orderNumber` is registered BEFORE `/:id` so Express doesn't capture `track/SHL-00001` as an order id.

---

## Authentication & Authorization

```ts
router.get('/me', requireAuth, controller.me);
router.get('/admin/orders', requireAuth, requireRole(ROLES.ADMIN), controller.list);
router.post('/orders', requireAuth, requireRole(ROLES.END_CLIENT), controller.create);
```

`req.user` after `requireAuth`: `{ id: string, role: string, iat: number, exp: number }`

**End-Client scope rule:** Every End-Client query must scope by `endClientId === req.user.id`. Never trust `endClientId` from request body for ownership.

---

## Data Model Rules

- All schemas: `{ timestamps: true }` + `deletedAt: { type: Date, default: null }`
- Never hard-delete — always set `deletedAt = new Date()`
- `email` fields: `lowercase: true, trim: true, unique: true`
- Add index for every new query pattern: `schema.index({ field: 1 })`

---

## Environment Variables

```
PORT                              # default 4000
MONGO_URI
JWT_ACCESS_SECRET
JWT_REFRESH_SECRET
JWT_ACCESS_EXPIRES_IN             # e.g. 15m
JWT_REFRESH_EXPIRES_IN            # e.g. 7d
BCRYPT_ROUNDS                     # 10
PARTNER_CREDENTIAL_ENCRYPTION_KEY # 32-byte base64
SES_REGION                        # default ap-southeast-2
SES_FROM                          # sender; must be a verified SES identity
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
FRONTEND_URL                      # used in email links
```

---

## Seeding

```bash
# From ship-rapid-be/
npx tsx scripts/seed-rate-card.ts
```

Upserts "Default B2B Rate Card" (14-zone, all B2B charges) and "Default B2C Rate Card" (5-zone slabs, COD 1.5%/₹25, GST 18%). Safe to run multiple times — updates existing, creates if missing. Uses `$unset` to clean stale fields from previous seeds.

Other seeders/migrations: `npm run seed:intl-all` (UPS/FedEx/GPX international tariffs), `npm run migrate:order-status` (old→new order status enum, idempotent). Admin login seed: `npm run seed:admin`.

---

## What's Built

| Layer | File | Purpose |
|-------|------|---------|
| Model | `userModel.ts` | IUser, User schema, role + status enums |
| Model | `kycModel.ts` | KYC document + status fields |
| Model | `orderModel.ts` | Full order schema incl. freight fields |
| Model | `rateCardModel.ts` | IRateCard, IZone, DEFAULT_B2B_ZONE_MATRIX |
| Model | `deliveryTypeModel.ts` | Delivery type metadata |
| Model | `deliveryTypePincodeModel.ts` | Per-pincode serviceability (FM/LM/prepaid/cod) |
| Model | `pincodeModel.ts` | Master pincode → state/city/district |
| Model | `auditLogModel.ts` | Admin action audit trail |
| Lib | `freightCalculator.ts` | B2B (zone matrix, per-kg) + B2C (weight slabs) freight |
| Lib | `pincodeZone.ts` | Pincode → B2B zone lookup (prefix map) |
| Lib | `mailer.ts` | Amazon SES email sender |
| Lib | `emailTemplates.ts` | HTML templates for invite + reset-password |
| Lib | `storage.ts` | Supabase Storage upload client |
| Lib | `csvHelper.ts` | Order list → CSV export |
| Service | `authService.ts` | register, login, invite, reset-password |
| Service | `kycService.ts` | draft, submit, admin review |
| Service | `orderService.ts` | create, bulk, estimate, serviceable pincodes |
| Service | `rateCardService.ts` | CRUD + zone management |
| Service | `deliveryTypeService.ts` | Delivery type + pincode management |
| Service | `clientService.ts` | Client list, detail, delivery type update |
| Service | `auditLogService.ts` | Log admin actions |
| Service | `reportService.ts` | KPIs, chart data |
| Validator | `orderValidator.ts` | createOrderSchema, bulkOrderRowSchema (with emptyToUndefined), estimateRateSchema |
| Validator | `deliveryTypeValidator.ts` | updatePincodeSchema (serviceability/prepaid/cod/centers) |
| Validator | `rateCardValidator.ts` | Rate card create/update Zod schemas |
| Script | `scripts/seed-rate-card.ts` | Seed default B2B + B2C rate cards |

---

## Roles and Permissions

- `role` on User: `admin` (super admin, always everything), `staff` (limited by `adminRoleId` → `AdminRole.permissions`), `end_client`.
- `src/constants/permissions.ts` is the only list of permissions. `requires` adds what an action depends on when a role is saved.
- **Every new admin endpoint must name its permission:** router uses `requireAuth, requireAdminPanel`, each route adds `requirePermission('x.y')`. Never use `requireRole(ROLES.ADMIN)`: it locks staff out.
- Permissions are read from the DB on every request, so role changes and disabling someone apply immediately.
- One endpoint, two permissions: `PATCH /admin/orders/:id/status` and bulk status need `orders.cancel` for CANCELLED, `orders.update_status` otherwise. Setting a client to approved/rejected/on_hold needs `kyc.review`.
- Roles and team (`/admin/roles`, `/admin/team`) are super-admin only and must stay out of the permission list, so nobody can raise their own access.
