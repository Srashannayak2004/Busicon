# Busicon

A paid 1:1 business-advice marketplace. Sellers (experts) set their own price, clients pay to start a private chat session, and the platform keeps a 25% commission. Payments are held in escrow, and a response-SLA guarantee automatically refunds clients when an expert doesn't reply in time. Payments are processed through [Razorpay](https://razorpay.com).

> Single always-on Node.js service + PostgreSQL. No build step, and the only runtime dependencies are `postgres` and `@electric-sql/pglite`.

## Features

**For clients**
- Browse and search experts, view profiles and reviews
- Pay to open a private chat session with an expert
- Automatic full refund if the expert misses their response SLA
- Complete a session, leave a review, or raise a dispute
- Coupon codes, notifications, and in-app invoices with a GST breakdown

**For experts (sellers)**
- Set your own price, response SLA, and session capacity
- Optional manual approval of incoming requests
- KYC verification, then payout requests (75% of each session)
- SLA score that affects search ranking

**For admins**
- KYC queue, payout approvals, and a transaction ledger
- Dispute resolution with read-only access to the chat transcript
- Moderation of auto-flagged contact-sharing and user reports
- Razorpay keys managed in-app (stored encrypted in the database)

**Platform**
- 25% / 75% commission split, escrow states, and a background sweep that handles SLA expiry, escrow release, and auto-close
- Razorpay payments, refunds, and webhooks (with deduplication of retries)
- Installable PWA (manifest, service worker, runtime-generated icons)
- Privacy policy and Terms pages

## How a session works

1. The client pays. The money is held in escrow and the chat opens as *Awaiting response*.
2. The expert must reply within their SLA. If they miss it, the SLA may be extended once, after which the client is refunded automatically through the Razorpay Refunds API.
3. The expert's first reply makes the session *active* and starts the escrow release timer.
4. Escrow is released to the expert when the client completes the session, or automatically once the release window passes. A client can dispute before then, and the funds stay in escrow until an admin resolves it.

## Tech stack

| Layer | Choice |
|---|---|
| Runtime | Node.js 20 or later |
| Backend | Plain Node HTTP server (`server/`), no framework |
| Database | PostgreSQL via [`postgres`](https://github.com/porsager/postgres); embedded [PGlite](https://github.com/electric-sql/pglite) for zero-setup local dev |
| Frontend | Vanilla JS single-page app (`public/`), hash routing, 4-second chat polling |
| Payments | Razorpay (orders, refunds, webhooks) |

## Project structure

```
server/
  index.js       Entry point: boot, migrate, seed, start HTTP server and sweep
  routes.js      API routes
  logic.js       Business rules: commission split, escrow, SLA, refunds, sweep
  razorpay.js    Razorpay API client and webhook verification
  settings.js    App settings (encrypted secrets stored in the DB)
  db.js          Postgres / PGlite adapter
  schema.sql     Database schema
  migrate.js     Runs the schema
  seed.js        Demo experts and clients
  http.js, util.js, icons.js
public/          Frontend: index.html, js/, styles.css, manifest, service worker, privacy and terms pages
test/
  e2e.js         End-to-end test suite
  ui-smoke.js    UI smoke test
docs/RUNBOOK.md  Deploy, go-live, and operations guide
render.yaml      Render blueprint
.env.example     Environment variable reference
```

## Quick start (local)

Requires Node.js 20 or later.

```bash
git clone https://github.com/Srashannayak2004/Busicon.git
cd Busicon
npm install
cp .env.example .env     # optional; see below
npm start
```

Open http://localhost:3000.

With no `DATABASE_URL` set, Busicon uses an embedded PGlite database stored in `./data/pg`, so no Postgres install is needed. On first boot it runs the migrations, creates the admin account, and seeds demo data.

Demo accounts (when `SEED_DEMO=1`) include a client, `ananya@demo.busicon.app` with password `demo1234`. Change or remove demo accounts before going live.

### Scripts

| Command | What it does |
|---|---|
| `npm start` / `npm run dev` | Start the server |
| `npm run migrate` | Run the database schema |
| `npm run seed` | Seed demo data |
| `npm test` | Run the end-to-end test suite |

## Configuration

Set these as environment variables (a `.env` file for local dev, or your host's dashboard in production).

| Variable | Required | Description |
|---|---|---|
| `SESSION_SECRET` | Production | Long random string, used for sessions and for encrypting stored secrets |
| `DATABASE_URL` | Production | PostgreSQL connection string. Empty means embedded PGlite (dev only) |
| `ADMIN_EMAIL` | Optional | First-boot admin email (default `admin@busicon.app`) |
| `ADMIN_PASSWORD` | Production | First-boot admin password. The admin is created only if none exists |
| `SEED_DEMO` | Optional | `1` seeds demo experts and clients, `0` skips them |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Optional | Override the keys saved in Admin → Settings |
| `PORT` | Optional | Defaults to `3000`; most hosts set it for you |
| `NODE_ENV` | Optional | Set to `production` when deployed |

The recommended way to add Razorpay keys is **Admin → Settings** inside the app. They are validated against Razorpay and stored encrypted in your database.

Generate a session secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## Connecting Razorpay

1. Sign up at razorpay.com. You start in Test Mode, and business KYC is only needed for live mode.
2. Generate a test API key (Dashboard → Settings → API Keys).
3. In Busicon, log in as admin, open **Settings**, paste the Key ID and Secret, and choose *Validate & save*.
4. In Razorpay, go to Settings → Webhooks and add the webhook URL shown in Busicon Settings (`https://<your-domain>/api/razorpay/webhook`). Use the same secret you entered in Busicon, and enable `payment.captured`, `payment.failed`, and `refund.processed`.
5. Test with card `4111 1111 1111 1111` (any future expiry and CVV) or UPI `success@razorpay`.

## Deployment

Busicon needs a Node.js 20+ host that stays running (not serverless) and a PostgreSQL database. Full instructions are in [`docs/RUNBOOK.md`](docs/RUNBOOK.md).

### Render (blueprint included)

1. In the Render dashboard choose **New → Blueprint** and select this repo.
2. Render reads `render.yaml`, creates the web service and a Postgres database, wires `DATABASE_URL`, and generates `SESSION_SECRET`.
3. Enter an `ADMIN_PASSWORD` when prompted. It becomes your admin login.
4. Once deployed, check `https://<your-service>.onrender.com/api/health`.

### Railway

1. New Project → Deploy from GitHub repo, then add a PostgreSQL database.
2. Set `DATABASE_URL` to `${{Postgres.DATABASE_URL}}`, plus `SESSION_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `NODE_ENV=production`.
3. Generate a public domain under Settings → Networking.

### Any host with Node 20+

```bash
npm install --omit=dev
SESSION_SECRET=... DATABASE_URL=postgres://... PORT=8080 NODE_ENV=production npm start
```

Use `GET /api/health` as the health check.

### Troubleshooting

- **`getaddrinfo ENOTFOUND dpg-...` on Render:** that is Render's *internal* database hostname, which only resolves from a service in the same region and workspace as the database. Put both in the same region, or use the database's **External Database URL** instead (the app enables TLS automatically for hostnames containing a dot).
- **Database stopped working after about 30 days on Render:** free Render Postgres databases expire after 30 days. Use a paid database or an external provider such as Neon.
- **Free web instances sleep when idle,** which can delay requests by 50 seconds or more and cause Razorpay webhooks to time out. Use a paid instance or an uptime pinger for anything handling real payments.
- **Data disappears between deploys:** you are on embedded PGlite. Set `DATABASE_URL` to a hosted Postgres.

## Before going live with real money

Test mode is fine for validation. Before accepting live payments, work through the compliance checklist in [`docs/RUNBOOK.md`](docs/RUNBOOK.md#4--before-going-live-with-real-money-india-compliance--from-the-spec-dont-skip), including:

- Razorpay live activation and **Razorpay Route** for marketplace split settlement
- Registered business entity, GST registration, and a CA review
- Lawyer-reviewed Terms, Privacy, and Refund policies
- A proper KYC/AML verification provider
- Database backups, monitoring, and rate limiting on auth endpoints

## Operations notes

- Run a **single instance** until row-level locking is added. The background sweep is idempotent, but multiple instances are not yet fully guarded.
- Chat uses 4-second polling, which is fine into the thousands of daily users. WebSockets or SSE can replace it later without schema changes.
- Payouts in v1 are recorded manually: transfer the money via bank or UPI, then use *Approve & pay* to record the reference.

## License

Proprietary, all rights reserved (`UNLICENSED`). Add a license file if you intend to open-source the project.
