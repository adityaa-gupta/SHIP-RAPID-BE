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
│   ├── order.ts             # ORDER_STATUS, PAYMENT_MODE, SHIPMENT_TYPE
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
│   ├── mailer.ts            # sendMail() via Google SMTP / Nodemailer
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
│   ├── pincodeModel.ts            # Master pincode data (state, city, district)
│   ├── rateCardModel.ts           # IRateCard, IZone, DEFAULT_B2B_ZONE_MATRIX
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
│   ├── orderService.ts       # createOrder, bulk, estimateRate, serviceablePincodes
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
    ├── orderValidator.ts         # createOrderSchema, bulkOrderRowSchema, estimateRateSchema
    ├── rateCardValidator.ts
    └── userValidator.ts (if present)

scripts/
└── seed-rate-card.ts    # Upserts Default B2B + Default B2C rate cards; run with npx tsx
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
- `lengthCm?`, `widthCm?`, `heightCm?` — for volumetric weight
- `orderAmount?`, `paymentMode?`, `codAmount?`
- `deliveryCity?`, `deliveryState?` — required for B2C zone resolution

**FreightBreakdown fields:** `originZone`, `destZone`, `deadWeightKg`, `volWeightKg`, `chargeableWeightKg`, `baseRate`, `baseFreight`, `fuelSurcharge`, `hpJkNeSurcharge`, `minFreightApplied`, `docketCharges`, `fov`, `greenTax`, `codCharge`, `subtotalBeforeGst`, `gst`, `total`

**B2B zone resolution:** `getZoneForPincode(pincode)` in `pincodeZone.ts` — looks up 3-digit then 2-digit prefix in a compiled map of ~20k pincodes. Returns `{ zone, surcharge }`.

**B2C zone resolution:** `getB2CZone(city, state, zones[])` — checks `cityOverrides[]` first, then `states[]`, defaults to `'D'`.

**FSC rule:** `fuelSurcharge = baseFreight × (fuelSurchargePercent / 100)` — calculated before adding any other charges to the running subtotal.

**GST rule:** Applied LAST — `gst = subtotalBeforeGst × (gstPercent / 100)`. `total = Math.round(subtotalBeforeGst + gst)`.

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
  courierId?:    ObjectId;    // null = default platform card
  endClientId?:  ObjectId;    // null = applies to all clients
  deletedAt:     Date | null;
}
```

`DEFAULT_B2B_ZONE_MATRIX` exported from `rateCardModel.ts` — the seeded 14×14 rate matrix.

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
- `createOrder(endClientId, data)` — validates pincodes → calculates freight → saves order
- `createOrderForClient(adminId, data)` — same + verifies client exists
- `bulkCreateOrders(endClientId, rows)` — per-row pincode check + freight calc (with caches)
- `adminBulkCreateOrders(adminId, endClientId, rows)` — same with admin attribution
- `estimateRate(endClientId, orderType, input)` — rate estimate without saving order
- `searchServiceablePincodes(key, search, limit, context?, paymentMode?)` — typeahead search with FM/LM + payment mode filtering + `$exists: false` legacy fallback

**Rate card lookup:** `getRateCardForClient(clientId, orderType)` — checks client's `rateCardAssignments` map first, falls back to default system card for that delivery type.

**Bulk response:** `BulkCreatedEntry` includes `{ row, orderNumber, recipientName, deliveryPincode, deliveryCity, deliveryState, deliveryType, paymentMode, codAmount, weightGrams, originZone, destZone, estimatedFreight }` — used by FE to build freight invoice XLSX.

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
GOOGLE_SMTP_USER                  # Gmail address
GOOGLE_SMTP_PASS                  # App password (not account password)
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
| Lib | `mailer.ts` | Google SMTP email sender |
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
