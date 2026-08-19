# Busicon — Deploy & Go-Live Runbook

The path from this repo to a live marketplace, in order.

---

## 1 · Deploy the app

Pick one. Busicon is a single always-on Node service + Postgres. No build step.

### Option A — Render (blueprint included)

1. Push this repo to GitHub (already done if you received it there)
2. [dashboard.render.com](https://dashboard.render.com) → **New → Blueprint** → select the repo
3. Render reads `render.yaml` and provisions the web service + a managed Postgres, wires `DATABASE_URL` and generates `SESSION_SECRET` automatically
4. Set `ADMIN_EMAIL` / `ADMIN_PASSWORD` in the service's Environment tab (or note the generated password from first-boot logs)
5. Deploy → open the URL → log in as admin

### Option B — Railway

1. [railway.app](https://railway.app) → **New Project → Deploy from GitHub repo**
2. **+ New → Database → PostgreSQL** in the same project
3. On the app service → Variables: `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (reference), `SESSION_SECRET` = long random string, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `NODE_ENV=production`
4. Railway auto-detects `npm start`. Generate a public domain under Settings → Networking.

### Option C — Fly.io / VPS / anything with Node 20+

```bash
npm install --omit=dev
SESSION_SECRET=… DATABASE_URL=postgres://… PORT=8080 NODE_ENV=production npm start
```

**Post-deploy sanity:** `GET https://your-app/api/health` → `{"ok":true}`. First-boot logs show migration, admin creation, and seeding.

---

## 2 · Connect Razorpay (test mode — do this today)

1. Sign up at **razorpay.com** → you land in **Test Mode** immediately (business KYC only needed for live mode)
2. Dashboard → Settings → **API Keys** → *Generate Test Key* → copy Key ID + Secret (secret is shown once)
3. Busicon → log in as admin → **Settings** → paste keys → *Validate & save* (validated live against Razorpay's API; stored encrypted in your DB)
4. Dashboard → Settings → **Webhooks** → *Add New Webhook*:
   - URL: copy from Busicon Settings (`…/api/razorpay/webhook`)
   - Secret: choose one, paste the same into Busicon Settings
   - Events: `payment.captured`, `payment.failed`, `refund.processed`
5. **End-to-end test:** open Busicon in an incognito window → log in as a demo client (`ananya@demo.busicon.app` / `demo1234`) → pay an expert → Razorpay test checkout opens → pay with card `4111 1111 1111 1111`, any future expiry, any CVV (or UPI `success@razorpay`) → chat unlocks in *Awaiting response* → check Dashboard → the payment appears in Razorpay; the ledger row appears in Busicon Admin → Transactions
6. **Test an auto-refund:** as the expert, don't reply past the SLA (set a 2h SLA on a test expert), or decline a manual-approval request → refund is issued via the Razorpay Refunds API — verify under Razorpay → Refunds

## 3 · Operating the marketplace

Daily admin loop (all in Admin panel):

- **KYC queue** — verify sellers' PAN/UPI before their payouts unlock
- **Payouts** — approve requests; v1 flow is: transfer via your bank/UPI, then *Approve & pay* records the reference. (RazorpayX or Route automates this later.)
- **Disputes** — read the full chat transcript (admin has read-only access), refund or release; refunds flow through Razorpay automatically
- **Moderation** — review auto-flagged contact-sharing and user reports
- **SLA compliance** — down-rank chronic SLA-missers in search

Wipe demo data for real launch: deploy with `SEED_DEMO=0` and a fresh database, or suspend the demo accounts from Admin → Users.

## 4 · Before going LIVE with real money (India compliance — from the spec, don't skip)

| Item | Why | Status |
|---|---|---|
| **Razorpay live activation** | Business KYC with Razorpay to accept real payments | ☐ |
| **Razorpay Route** | RBI requires marketplaces that collect-and-split to use an authorized Payment Aggregator's split product (Route) or register as one. v1's collect-then-payout ledger is fine for test/validation; move settlement to Route before scaling live volume. The ledger model maps 1:1 (75% transfer to seller's linked account, 25% retained). | ☐ |
| **Business entity** | Register (Pvt Ltd/LLP) before handling payouts & GST | ☐ |
| **GST + CA** | The 25% commission is a taxable service; invoices in-app show GST breakdown — have a CA confirm registration & filing | ☐ |
| **ToS, Privacy, Refund policies** | Required for app stores & legal protection — lawyer-drafted; link them from the signup screen | ☐ |
| **KYC/AML provider** | Replace admin-eyeball KYC with PAN/Aadhaar verification API (Signzy, Digio, Karza…) | ☐ |
| **SMS OTP login** | Add MSG91/Twilio for phone-first auth (v1 is email+password) | ☐ |
| **Backups & monitoring** | Enable Postgres backups on your host; point uptime checks at `/api/health` | ☐ |

## 5 · Scaling notes

- Chat uses 4s polling — fine into thousands of DAU; swap to WebSockets/SSE later without schema changes
- The sweep engine is idempotent; multiple instances won't double-refund (refund state transitions are guarded), but run a single instance until you add row-level locking
- `webhook_events` table dedupes Razorpay webhook retries
- Rate-limiting and CAPTCHA on auth endpoints are recommended before heavy marketing
