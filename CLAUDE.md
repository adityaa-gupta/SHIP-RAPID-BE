# Backend: ship-rapid-be

Node.js + Express 5 + JavaScript (CommonJS). Read the root `../CLAUDE.md` first for project-wide context.

---

## Language & Module System

- **TypeScript** — strict mode on. Use ES module-style imports (`import`/`export`), compiled to CommonJS via `tsc`.
- Dev: `npm run dev` (nodemon + tsx, hot-reload on `.ts` changes).
- Production: `npm run build` (emits to `dist/`), then `npm start` (runs `dist/server.js`).
- Entry point: `src/server.ts` → compiles to `dist/server.ts`.

---

## Folder Structure

```
src/
├── server.ts               # App bootstrap: DB connect, middleware, route mount
├── types/
│   ├── express.d.ts        # Augments Request with req.user: { id, role }
│   └── env.d.ts            # Types all process.env variables
├── lib/
│   ├── AppError.ts         # Typed error class — throw this instead of plain Error
│   └── QueryBuilder.ts     # Fluent pagination/filtering/sorting for Mongoose
├── constants/
│   ├── roles.ts            # ROLES const + Role type
│   ├── status.ts           # STATUS const + UserStatus type
│   └── auth.ts             # AUTH_CONSTANTS (cookie name, token expiry)
├── helpers/
│   ├── authHelper.ts       # hashPassword, comparePassword, generateTokens
│   └── responseHelper.ts   # successResponse, errorResponse
├── middlewares/
│   ├── authMiddleware.ts   # requireAuth, requireRole(role)
│   └── loggerMiddleware.ts # Request logger
├── models/
│   └── userModel.ts        # Mongoose User schema + IUser interface
├── validators/
│   └── authValidator.ts    # Zod schemas: registerSchema, loginSchema + inferred types
├── controllers/
│   └── authController.ts   # Thin: validate → call service → send response
├── services/
│   └── authService.ts      # Business logic (class, exported as singleton)
└── routes/
    └── authRoutes.ts       # Route definitions → controller methods
```

**Adding a new module** (e.g., KYC): create `validators/kycValidator.ts`, `models/kycModel.ts`, `services/kycService.ts`, `controllers/kycController.ts`, `routes/kycRoutes.ts`, then mount in `server.ts`. Never skip a layer.

---

## API Conventions

**Base path:** `/api/v1/`

**Response envelope — always use `responseHelper.js`:**
```js
// Success
successResponse(res, data, meta = null, statusCode = 200)
// → { success: true, data, meta, error: null }

// Error
errorResponse(res, errorCode, message, details = null, statusCode = 400)
// → { success: false, data: null, meta: null, error: { code, message, details } }
```

**Error codes in use:** `VALIDATION_FAILED`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `INTERNAL_SERVER_ERROR`, `KYC_NOT_APPROVED`, `PARTNER_API_FAILED`, `RATE_CARD_MISSING`, `BULK_FILE_INVALID`.

**Pagination params:** `?page=1&limit=20&sort=-createdAt`
**Response meta for lists:** `{ page, limit, total, totalPages }`

---

## Controller Pattern

Controllers are thin. The exact shape every controller handler must follow:

```js
exports.handlerName = async (req, res) => {
  try {
    // 1. Validate with Zod
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return errorResponse(res, 'VALIDATION_FAILED', 'Invalid input data', result.error.format(), 400);
    }

    // 2. Call service
    const data = await someService.doThing(result.data);

    // 3. Respond
    return successResponse(res, data, null, 200);
  } catch (error) {
    if (error.code) {
      return errorResponse(res, error.code, error.message, null, error.statusCode || 400);
    }
    console.error('HandlerName Error:', error);
    return errorResponse(res, 'INTERNAL_SERVER_ERROR', 'An unexpected error occurred', null, 500);
  }
};
```

**Never query MongoDB from a controller.** All DB access goes through the service layer.

---

## Service Pattern

Services are classes exported as singletons. They throw structured errors that controllers catch:

```js
// Throw like this inside a service:
const error = new Error('Human-readable message');
error.code = 'CONFLICT';       // one of the established error codes
error.statusCode = 409;
throw error;
```

---

## Validation Pattern

- Zod schemas live in `validators/`. Every validator file exports named schemas.
- Always validate at the controller boundary using `.safeParse()` — never inside a service.
- Validation schema shape should match the frontend Zod schema exactly (same field names, same rules).

---

## Authentication & Authorization

```js
const { requireAuth, requireRole } = require('../middlewares/authMiddleware');
const ROLES = require('../constants/roles');

// Protect any authenticated route:
router.get('/me', requireAuth, controller.me);

// Admin-only:
router.get('/admin/kyc', requireAuth, requireRole(ROLES.ADMIN), controller.listKyc);

// End-Client (also scope queries to req.user.id inside the service):
router.post('/orders', requireAuth, requireRole(ROLES.END_CLIENT), kycApprovedMiddleware, controller.createOrder);
```

`req.user` after `requireAuth`: `{ id, role, iat, exp }`

**End-Client guard rule:** Every End-Client service method must scope DB queries by `endClientId === req.user.id`. Never trust IDs from the request body for ownership.

**Refresh token:** stored as an httpOnly cookie named from `AUTH_CONSTANTS.COOKIE_REFRESH_TOKEN`. Never returned in response body.

---

## Mongoose / Data Model Rules

- All schemas use `{ timestamps: true }` (auto `createdAt`, `updatedAt`).
- All schemas have `deletedAt: { type: Date, default: null }` — never hard-delete.
- Enums come from `constants/roles.js` and `constants/status.js` — never hardcode strings.
- `email` fields: `lowercase: true, trim: true, unique: true`.
- Indexes: define them in the schema or via `schema.index()`. Required indexes per collection are in `context.md` §8.10.

---

## Environment Variables

Loaded via `dotenv` at top of `server.js`. Required keys:
```
PORT                              # default 3000
MONGO_URI
JWT_ACCESS_SECRET
JWT_REFRESH_SECRET
JWT_ACCESS_EXPIRES_IN             # e.g. 15m
JWT_REFRESH_EXPIRES_IN            # e.g. 7d
BCRYPT_ROUNDS                     # 10
PARTNER_CREDENTIAL_ENCRYPTION_KEY # 32-byte base64
```
Email, S3, and partner credentials to be added as those modules are built.

---

## Reusable Classes

### `AppError` (`src/lib/AppError.ts`)
Always throw this instead of a plain `Error`. Controllers catch it via `instanceof AppError`.
```ts
throw AppError.conflict('An account with this email already exists');
throw AppError.notFound('User');
throw AppError.unauthorized();
throw new AppError('PARTNER_API_FAILED', 'Delhivery timed out', 502);
```
Static factories: `.badRequest()`, `.unauthorized()`, `.forbidden()`, `.notFound()`, `.conflict()`.

### `QueryBuilder` (`src/lib/QueryBuilder.ts`)
Applies filtering, sorting, and pagination to any Mongoose model. Returns `{ data, meta }`.
```ts
// In a service method:
const result = await new QueryBuilder(User, req.query)
  .filter()    // strips page/limit/sort; maps [gte] → $gte etc.
  .sort()      // ?sort=-createdAt,name  (comma-sep, dash = desc)
  .paginate()  // ?page=1&limit=20  (limit capped at 100)
  .exec();     // runs data + countDocuments in parallel

return successResponse(res, result.data, result.meta);
// meta: { page, limit, total, totalPages }
```

## What's Built

| File | Purpose |
|------|---------|
| `src/server.ts` | Bootstrap, DB connect, middleware stack, route mounting |
| `src/types/express.d.ts` | Augments `Request` with `req.user: { id, role }` |
| `src/types/env.d.ts` | Types all `process.env` variables — no more `string \| undefined` |
| `src/lib/AppError.ts` | Typed application error class with code, statusCode, details |
| `src/lib/QueryBuilder.ts` | Fluent filtering/sorting/pagination for Mongoose queries |
| `src/models/userModel.ts` | `IUser` interface + User schema |
| `src/helpers/authHelper.ts` | hashPassword, comparePassword, generateTokens |
| `src/helpers/responseHelper.ts` | successResponse, errorResponse |
| `src/middlewares/authMiddleware.ts` | requireAuth, requireRole |
| `src/middlewares/loggerMiddleware.ts` | Request logger |
| `src/validators/authValidator.ts` | registerSchema, loginSchema (Zod) + inferred types |
| `src/services/authService.ts` | registerUser, loginUser — throws AppError |
| `src/controllers/authController.ts` | register, login, logout, refresh, me |
| `src/routes/authRoutes.ts` | POST /register, /login, /logout, /refresh; GET /me |
| `src/constants/roles.ts` | ROLES const + `Role` type |
| `src/constants/status.ts` | STATUS const + `UserStatus` type |
| `src/constants/auth.ts` | Cookie names, token expiry |

---

## Keeping This File Current

When you add a new module or establish a new pattern, update:
- The "What's Built" table above
- The folder structure diagram if new directories are added
- Root `../CLAUDE.md` build status checklist
