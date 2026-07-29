/* Optional starter data: 12 realistic experts + 2 demo clients so a fresh deploy
   isn't an empty marketplace. Runs when the experts table is empty and SEED_DEMO != '0'.
   All seeded accounts use password: demo1234 */
'use strict';
const { one, q } = require('./db');
const U = require('./util');

const EXPERTS = [
  ['rajesh',   'Rajesh Malhotra',   'D2C & E-commerce',        'Scaled 3 D2C brands past ₹10Cr ARR — growth, ops & marketplace strategy', 12, 2000, false, 4,  5, false, 'available', true,  true,  'Co-founder, VedaCare (exited)', 'English, Hindi', 222, 'Built and exited two consumer brands; currently running a ₹14Cr ARR ayurvedic D2C company. Ask me about profitable growth, marketplace vs own-site mix, and hiring your first ops team.'],
  ['priya',    'Priya Deshmukh',    'SaaS & Tech',             'GTM & pricing for early-stage SaaS · ex-Freshworks product leader',        9,  1500, false, 24, 4, false, 'available', true,  false, 'ex-Freshworks, advisor to 11 SaaS startups', 'English, Hindi, Marathi', 280, 'I help Indian SaaS founders go from ₹0 to first ₹1Cr ARR: positioning, pricing pages, outbound that books meetings, and when to hire your first AE.'],
  ['arjun',    'Arjun Mehta',       'Export / Import',         '15 yrs in EXIM — DGFT, IEC, LC payments, finding overseas buyers',         15, 2500, false, 24, 3, true,  'away',      true,  false, 'Director, Mehta Overseas', 'English, Hindi, Gujarati', 200, 'Third-generation exporter. I review export deals, help you avoid LC fraud, and navigate DGFT schemes. I personally review every request before accepting.'],
  ['kavita',   'Kavita Rao',        'Food & Beverage',         'Built a 40-outlet cloud kitchen network — menus, margins, aggregator math', 8, 2000, false, 4,  6, false, 'available', true,  true,  'Founder, Khaana Labs', 'English, Hindi, Kannada', 340, 'From one 200 sq ft kitchen to 40 outlets across 6 cities. I can tell you within one session whether your food business unit economics work.'],
  ['farooq',   'Mohammed Farooq',   'Manufacturing',           'MSME manufacturing — Udyam benefits, vendor development, shop-floor costing', 18, 1000, false, 48, 3, false, 'available', false, false, 'MD, Precision AutoComp', 'English, Hindi, Urdu', 150, 'Run a 120-worker auto components unit near Pune. Happy to help smaller manufacturers with costing, OEM vendor registration and quality systems.'],
  ['sneha',    'Sneha Kulkarni',    'Digital Marketing',       'Performance marketing on ₹50L+/month budgets — Meta, Google, retention',    7, 1800, false, 2,  8, false, 'available', true,  true,  'Founder, GrowthTonic Agency', 'English, Hindi, Marathi', 25, 'My agency manages ₹6Cr+ of annual ad spend. I audit your funnel live in chat and tell you exactly where the money is leaking.'],
  ['vikram',   'Vikram Singhania',  'Finance & Fundraising',   'CA & CFO-for-hire — raised ₹120Cr across seed to Series B',                14, 3000, false, 24, 3, false, 'available', true,  false, 'Partner, Singhania & Associates', 'English, Hindi', 255, 'I sit on the other side of the table in diligence. I will tell you what your deck is missing and whether your valuation ask is realistic.'],
  ['deepa',    'Deepa Nair',        'Retail',                  '200+ kirana-to-modern-retail conversions — layout, inventory, POS discipline', 11, 800, true, 24, 4, false, 'available', false, false, 'Retail consultant, ex-Reliance Retail', 'English, Hindi, Malayalam, Tamil', 180, 'I modernise family-run stores: planograms, dead-stock cleanup, simple POS + inventory systems, and staff incentives that actually work.'],
  ['rohan',    'Rohan Gupta',       'Logistics & Supply Chain','ex-Delhivery — cut logistics cost 15-30% for 60+ D2C brands',               9, 1200, false, 4,  5, false, 'away',      true,  false, 'Founder, ShipSmart Advisory', 'English, Hindi', 120, 'Courier contracts, NDR reduction, COD reconciliation, regional warehouse math. Bring your shipping invoices — I will find the leak.'],
  ['ishita',   'Ishita Banerjee',   'EdTech',                  'Built a 2L-student test-prep app, bootstrapped — community-led growth',     5, 1000, true, 24, 4, false, 'available', false, false, 'Co-founder, PrepNest', 'English, Hindi, Bengali', 300, 'New to Busicon — offering free sessions while I build reviews. I know community-led and referral growth for edtech inside out.'],
  ['harpreet', 'Harpreet Singh Bedi','Agritech',               'FPO supply chains & agri-input distribution across Punjab and MP',          6, 1000, false, 48, 3, false, 'available', false, false, 'Founder, KhetLink', 'English, Hindi, Punjabi', 90, 'I work with 40+ farmer producer organisations on procurement and distribution. I can save you months of trial and error.'],
  ['meera',    'Meera Krishnan',    'Fashion & Apparel',       'Apparel sourcing & small-batch manufacturing — Tiruppur to your label',     10, 1500, false, 4,  2, false, 'available', true,  false, 'Founder, Thread & Form', 'English, Tamil, Hindi', 8, 'I help new fashion labels find reliable manufacturers for 50-500 piece runs, negotiate rates, and set up QC.']
];

const CLIENTS = [
  ['ananya', 'Ananya Iyer', 'Gleam Skincare', 'D2C & E-commerce', 210],
  ['nikhil', 'Nikhil Verma', 'BrewNest Coffee', 'Food & Beverage', 40]
];

async function run(){
  if (process.env.SEED_DEMO === '0') return console.log('[seed] skipped (SEED_DEMO=0)');
  const existing = await one('SELECT COUNT(*) AS c FROM business_profiles');
  if (Number(existing.c) > 0) return console.log('[seed] experts already present — skipping');

  const t = U.now();
  const pw = U.hashPassword('demo1234');
  for (const e of EXPERTS){
    const [slug, name, industry, headline, years, price, free, sla, maxc, approval, avail, verified, featured, company, langs, hue, bio] = e;
    const uid = 'u_' + slug;
    await q('INSERT INTO users (id, name, email, phone, password_hash, roles, hue, status, tos_at, created_at) VALUES ($1,$2,$3,\'\',$4,\'seller,client\',$5,\'active\',$6,$6) ON CONFLICT (id) DO NOTHING',
      [uid, name, slug + '@demo.busicon.app', pw, hue, t]);
    await q(
      `INSERT INTO business_profiles (user_id, headline, bio, industry, years, experience_tier, price, is_free_available,
        availability, requires_manual_approval, sla_hours, max_concurrent, kyc_status, languages, verified, featured, company, joined_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'verified',$13,$14,$15,$16,$17) ON CONFLICT (user_id) DO NOTHING`,
      [uid, headline, bio, industry, years, years >= 5 ? 'established' : 'new', price, free, avail, approval, sla, maxc, langs, verified, featured, company, t]
    );
    await q(`INSERT INTO kyc_records (user_id, pan, gstin, upi, status, submitted_at) VALUES ($1,$2,'',$3,'verified',$4) ON CONFLICT (user_id) DO NOTHING`,
      [uid, slug.slice(0, 3).toUpperCase() + 'PK' + (1000 + Math.floor(Math.random() * 9000)) + 'F', slug + '@okhdfcbank', t]);
    await q('INSERT INTO client_profiles (user_id, business_name, industry, interests) VALUES ($1,$2,$3,\'\') ON CONFLICT (user_id) DO NOTHING',
      [uid, company, industry]);
  }
  for (const c of CLIENTS){
    const [slug, name, biz, industry, hue] = c;
    const uid = 'u_' + slug;
    await q('INSERT INTO users (id, name, email, phone, password_hash, roles, hue, status, tos_at, created_at) VALUES ($1,$2,$3,\'\',$4,\'client\',$5,\'active\',$6,$6) ON CONFLICT (id) DO NOTHING',
      [uid, name, slug + '@demo.busicon.app', pw, hue, t]);
    await q('INSERT INTO client_profiles (user_id, business_name, industry, interests) VALUES ($1,$2,$3,\'\') ON CONFLICT (user_id) DO NOTHING',
      [uid, biz, industry]);
  }
  console.log('[seed] 12 demo experts + 2 demo clients created (password: demo1234)');
}

if (require.main === module) run().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
module.exports = { run };
