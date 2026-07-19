# Ship-Rapid — Backend

REST API for **Ship-Rapid**, a logistics handling platform. A business (the **Client**) onboards its own customers (**End-Clients**) and routes shipping orders through third-party courier partners (Delhivery, Ekart, Bluedart, UPS, FedEx, DHL, GPX…). The platform is the routing, pricing, tracking, and reporting layer on top of those couriers — it does not do physical fulfilment.

> Frontend lives in the companion repo **ship-rapid-fe**.

---

## Tech Stack

| Layer | Choice |
|-------|--------|
| Runtime | Node.js + Express 5 |
| Language | TypeScript (strict, compiles to CommonJS via `tsc`) |
| Database | MongoDB + Mongoose |
| Auth | JWT — access (15 min) + refresh (7 d, httpOnly cookie), bcrypt password hashing |
| File storage | Supabase Storage (S3-compatible) — KYC & shipment documents |
| Email | Nodemailer (via mail-proxy route) |
| Excel/CSV | xlsx (SheetJS) — bulk order parsing + rate-card imports |
| Validation | Zod at every controller boundary |

---

## Getting Started

```bash
npm install
cp .env.example .env      # then fill in the values
npm run dev               # nodemon + tsx hot-reload on :4000
```

Build & run production:

```bash
npm run build             # tsc -> dist/
npm start
```

### Environment

All variables are documented in [`.env.example`](./.env.example). Key ones:

| Var | Purpose |
|-----|---------|
| `PORT` | API port (default 4000) |
| `MONGO_URI` | MongoDB Atlas connection string |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | JWT signing secrets |
| `CORS_ORIGINS` | Comma-separated allowed origins |
| `FRONTEND_URL` | Used in invite / password-reset email links |
| `PARTNER_CREDENTIAL_ENCRYPTION_KEY` | 32-byte base64 key for encrypting partner credentials |
| `SUPABASE_*` | Supabase Storage bucket + S3 credentials |
| `MAIL_PROXY_URL` / `MAIL_PROXY_SECRET` | Outbound email proxy |

> Never commit `.env` — only `.env.example` is tracked.

---

## Scripts

| Script | What it does |
|--------|--------------|
| `npm run dev` | Hot-reloading dev server |
| `npm run build` / `npm start` | Compile to `dist/` and run |
| `npm run seed:admin` | Seed the default admin (`admin@gmail.com` / `Admin@123`) |
| `npm run seed:rate-card` | Seed default B2B + B2C rate cards |
| `npm run seed:pincodes` / `seed:delivery-types` / `seed:b2b-serviceability` / `seed:b2c-serviceability` | Seed domestic reference data |
| `npm run seed:intl-ups` / `seed:intl-fedex` / `seed:intl-gpx` | Import a partner's international tariff sheet |
| `npm run seed:intl-all` | Import all three international tariffs |

All seeders are **idempotent** (upsert).

---

## API Conventions

- **Base path:** `/api/v1`
- **Envelope:** `{ success, data, meta, error }`
- **Auth:** `Authorization: Bearer <accessToken>`; refresh token in httpOnly cookie
- **Pagination:** `?page=1&limit=20&sort=-createdAt` → `meta: { page, limit, total, totalPages }`
- **Errors:** typed codes (`VALIDATION_FAILED`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_CARD_MISSING`, …)

---

## What's Built

- **Auth & onboarding** — register/login/refresh/logout, invite-only End-Client onboarding, forgot/reset password
- **KYC** — draft, submit, admin review (approve / reject / hold)
- **Client management** — list, detail, delivery-type + rate-card assignment, activity log
- **Rate cards** — B2B 14-zone matrix + B2C 5-zone weight slabs, full CRUD, freight calculator (FSC on base only, GST last)
- **Delivery types & pincode serviceability** — FM/LM + prepaid/COD flags per pincode
- **Orders** — single, admin-on-behalf, and bulk CSV/XLSX upload with per-row validation + freight calc
- **Order tracking** — immutable `order_trackings` collection, single-writer status updates, admin override
- **International rate cards** — partner-specific cards (UPS/FedEx/DHL/GPX), 14-step freight calculator, compare-then-select quotes API, ODA master, XLSX importers
- **Reports & audit log** — KPIs/charts data + audit trail on every admin mutation

---

## Project Structure

```
src/
├── server.ts            # app bootstrap + route mounting
├── constants/           # enums (roles, order status, delivery types, audit actions, …)
├── controllers/         # request handlers (Zod-validate -> service)
├── services/            # business logic + DB access (singletons)
├── models/              # Mongoose schemas
├── validators/          # Zod schemas
├── lib/                 # freight calculators, storage, mailer, AppError, QueryBuilder
├── middlewares/         # auth, logger, upload
└── helpers/             # response + auth helpers
scripts/                 # idempotent seeders / one-off migrations
```

See [`CLAUDE.md`](./CLAUDE.md) for detailed backend patterns and the rate-card / freight rules.
