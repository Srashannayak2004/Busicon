# Busicon

**A paid 1:1 business-advice marketplace.** Business owners and operators sell chat sessions at their own price. Clients pay through Razorpay, funds sit in escrow, sellers must respond within their stated SLA or the client is auto-refunded. The platform keeps **25%**, sellers keep **75%**.

Built as a single deployable Node.js service — no build step, two dependencies, works on any host with Node 20+.

---

## Quick start (local, zero setup)

```bash
npm install
npm start
# → http://localhost:3000
```

With no `DATABASE_URL`, Busicon runs on an **embedded Postgres (PGlite)** stored in `./data/pg` — nothing to install. On first boot it:

1. Creates the schema (idempotent — safe on every boot)
2. Creates the admin account → `admin@busicon.app` (password printed to the console, or set `ADMIN_EMAIL` / `ADMIN_PASSWORD`)
3. Seeds 12 demo experts + 2 demo clients (password `demo1234`) so the marketplace isn't empty — disable with `SEED_DEMO=0`

## Connect your Razorpay account (the important part)

Payments run in a clearly-labeled **simulation mode** until Razorpay is connected — you can test every flow first, no gateway needed.

1. Create a free account at [razorpay.com](https://razorpay.com) (test mode works before business activation/KYC)
2. Razorpay Dashboard → **Settings → API Keys → Generate Test Key** — copy the Key ID (`rzp_test_…`) and Key Secret
3. Open your deployed Busicon → log in as **admin** → **Settings** → *Connect your Razorpay account* → paste both keys
   - The app validates them live against the Razorpay API, then stores them **AES-256-GCM encrypted** in your own database
4. Razorpay Dashboard → **Settings → Webhooks → Add New Webhook**
   - URL: shown on the same Settings page (`https://your-app…/api/razorpay/webhook`)
   - Events: `payment.captured` (required), `payment.failed`, `refund.processed`
   - Set a webhook secret and paste it into Busicon Settings too
5. Done — checkout switches from simulation to the real Razorpay modal automatically. Test with card `4111 1111 1111 1111` (any CVV/expiry) or `success@razorpay` UPI in test mode.

To go live later: generate **Live keys** after Razorpay activates your business, and paste them in the same Settings form.

> Alternative: set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` as env vars — env overrides the in-app settings.

## Deploy

Any always-on Node host works (the SLA/escrow engine runs an in-process 60s sweep — avoid serverless for v1). See **[docs/RUNBOOK.md](docs/RUNBOOK.md)** for click-by-click guides:

- **Render** — `render.yaml` blueprint included (web service + managed Postgres)
- **Railway** — add a Postgres plugin, set env vars, deploy
- Fly.io / VPS — `npm start`, set `DATABASE_URL`, `SESSION_SECRET`, `PORT`

**Production env vars (minimum):**

| Var | Purpose |
|---|---|
| `SESSION_SECRET` | Long random string — sessions + secret encryption. **Required.** |
| `DATABASE_URL` | Postgres connection string. Falls back to embedded PGlite if empty (fine for testing, not for real traffic). |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | First-boot admin credentials |
| `SEED_DEMO` | `0` to launch without demo experts |

## What's inside

```
server/
  index.js     boot: migrate → seed → routes → 60s sweep engine → listen
  http.js      zero-dependency micro framework (routing, JSON, cookies, raw body, static)
  db.js        Postgres (postgres) ⇄ embedded PGlite adapter — same SQL both ways
  schema.sql   full schema: users, profiles, transactions, chats, messages, reviews,
               payouts, kyc, notifications, disputes, flags, settings, webhook_events
  logic.js     the marketplace state machine: 25/75 split, escrow hold/release/refund,
               SLA auto-refund (real Razorpay refunds), manual approval, capacity caps,
               anti-disintermediation detection, reviews, payouts, KYC, disputes
  razorpay.js  Razorpay REST client (orders, refunds, HMAC verification) — no SDK
  routes.js    REST API + admin API + Razorpay webhook
public/        the web app (vanilla SPA, no build step)
test/
  e2e.js       60+ assertions over real HTTP (run: npm test)
  ui-smoke.js  renders every screen through the live server
```

**Key flows:**

- **Pay & unlock**: server creates a Razorpay Order → official checkout modal → signature verified server-side → webhook confirms capture (idempotent) → transaction ledger row (gross / 25% fee / 75% net) → chat opens in *awaiting response* with the seller's SLA deadline
- **Escrow**: `held` → released when either side completes the session, or auto-released 48h (configurable) after the seller's first reply, or refunded (SLA miss / decline / dispute) — refunds go through the actual Razorpay Refund API
- **Seller controls**: own price (tier presets ₹1,000/₹2,000/free/custom — suggestions, not limits), availability (Available/Away/DND), max concurrent sessions, optional accept/decline approval, self-service profile edits
- **Admin**: revenue dashboard, full ledger + CSV, user management, KYC queue (gates payouts), payout approvals, dispute resolution (refund/release), content moderation, SLA compliance + down-ranking, platform settings, Razorpay connection

## Tests

```bash
npm test              # end-to-end API suite (fresh embedded DB each run)
node test/ui-smoke.js # renders every screen against a live server
```

## Not yet in v1 (by design)

Phone OTP login (needs an SMS provider — email+password ships first), file attachments in chat, push/email notifications (in-app only), Razorpay **Route** split-settlement (see RUNBOOK — required before scaling live payments in India), native mobile apps.
