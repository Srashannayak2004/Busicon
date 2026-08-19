/* Busicon views (part 2): seller home, wallet & payouts, seller profile + KYC,
   admin panel (overview, ledger, users, KYC, payouts, disputes, moderation, SLA, settings + Razorpay connect). */
'use strict';

/* ---------- SELLER HOME ---------- */
function vSellerHome(){
  var me = sessionUser(), p = prof(me.id);
  var d = C.sellerHome;
  if (!p) return shell('<div class="card pad-lg center"><div class="h2">Finish your expert profile</div><p class="sub" style="margin:8px 0 14px">Two minutes: headline, price, response SLA — then you appear in Discovery.</p><button class="btn block" data-action="become-seller">Set up expert profile</button></div>', { nav: 'seller', tab: 'home' });
  if (!d) return shell(spinner('Loading dashboard…'), { nav: 'seller', tab: 'home' });
  var w = d.wallet;
  var chats = d.chats.map(function(id){ return chatById(id) || null }).filter(Boolean);
  var pendingReqs = chats.filter(function(c){ return c.status === 'pending_approval' });
  var awaiting = chats.filter(function(c){ return c.status === 'awaiting_response' }).sort(function(a, b){ return a.sla_deadline_at - b.sla_deadline_at });
  var actives = chats.filter(function(c){ return c.status === 'active' });
  var avails = [['available','Available','avail'],['away','Away','away'],['dnd','Do not disturb','dnd']];
  var inner =
    '<div style="display:flex;align-items:center;gap:12px">' + avatarHtml(me, 52, p.availability) +
      '<div style="flex:1"><div class="h2">Hi, ' + esc(me.name.split(' ')[0]) + '</div><div class="tiny">' + esc(p.headline).slice(0, 60) + '…</div></div></div>' +
    '<div class="card" style="padding:13px 15px"><div class="tiny" style="font-weight:700;margin-bottom:8px;letter-spacing:.04em">YOUR STATUS — SHOWN TO CLIENTS BEFORE THEY PAY</div>' +
      '<div class="seg">' + avails.map(function(a){ return '<button class="' + (p.availability === a[0] ? 'on ' + a[2] : '') + '" data-action="set-avail" data-v="' + a[0] + '">' + a[1] + '</button>' }).join('') + '</div>' +
      (p.availability === 'dnd' ? '<div class="tiny" style="margin-top:8px;color:var(--red)">New paid requests are paused. Existing sessions still count toward your SLA.</div>' : '<div class="tiny" style="margin-top:8px">Capacity: ' + d.capacity + ' / ' + p.max_concurrent + ' concurrent sessions' + (d.capacity >= p.max_concurrent ? ' — <b style="color:var(--amber)">at capacity, new requests paused</b>' : '') + '</div>') + '</div>' +
    '<div class="statgrid">' +
      '<div class="stat hero"><div class="k">' + icon('wallet', 13) + ' This month</div><div class="v money">' + inr(d.monthNet) + '</div><div class="s">net earnings (75% share)</div></div>' +
      '<div class="stat"><div class="k">Available</div><div class="v money">' + inr(w.available) + '</div><div class="s">' + inr(w.pending) + ' in escrow</div></div>' +
      '<div class="stat"><div class="k">Rating</div><div class="v">' + (p.rating_count ? Number(p.rating_avg).toFixed(1) + ' ★' : '—') + '</div><div class="s">' + p.rating_count + ' reviews · ' + p.total_sessions + ' sessions</div></div>' +
      '<div class="stat"><div class="k">SLA health</div><div class="v" style="color:' + (p.sla_miss_count ? 'var(--amber)' : 'var(--green)') + '">' + (p.sla_miss_count ? p.sla_miss_count + ' missed' : 'Perfect') + '</div><div class="s">promise: ' + slaLabel(p.sla_hours) + '</div></div></div>' +
    (pendingReqs.length ? '<div class="sec-title">Requests to review <span class="pill amber">' + pendingReqs.length + '</span></div>' +
      pendingReqs.map(function(c){
        var cu = user(c.client_id);
        return '<div class="card" style="border-color:#F3D9A4;background:#FFFDF6"><div style="display:flex;gap:11px;align-items:center">' + avatarHtml(cu, 42) +
          '<div style="flex:1;min-width:0"><b>' + esc(cu ? cu.name : '') + '</b><div class="tiny">' + inr(c.price) + ' paid · waiting in escrow · auto-refund in <b><span data-deadline="' + c.sla_deadline_at + '">' + left(c.sla_deadline_at - now()) + '</span></b></div></div></div>' +
          '<div style="display:flex;gap:8px;margin-top:11px"><button class="btn sm danger soft" style="flex:1" data-action="decline-req" data-id="' + c.id + '">Decline</button><button class="btn sm green" style="flex:1" data-action="accept-req" data-id="' + c.id + '">Accept</button><button class="btn sm ghost" data-action="go" data-to="#/chat/' + c.id + '">View</button></div></div>';
      }).join('') : '') +
    (awaiting.length ? '<div class="sec-title">Respond to meet your SLA <span class="pill blue">' + awaiting.length + '</span></div>' +
      awaiting.map(function(c){
        var cu = user(c.client_id);
        var mins = c.sla_deadline_at - now();
        var urgent = mins < 90 * 60e3;
        var fm = C.sellerHome.firstMsgs[c.id];
        return '<div class="card" ' + (urgent ? 'style="border-color:#F5C6C0;background:#FFFBFA"' : '') + '><div style="display:flex;gap:11px;align-items:flex-start">' + avatarHtml(cu, 42) +
          '<div style="flex:1;min-width:0"><b>' + esc(cu ? cu.name : '') + '</b> <span class="tiny">paid ' + inr(c.price) + '</span>' +
          (fm ? '<div class="rs" style="max-width:none;white-space:normal;font-size:12.5px;margin-top:3px;color:var(--muted)">“' + esc(fm) + '…”</div>' : '') +
          '<div class="tiny" style="margin-top:6px;font-weight:700;color:' + (urgent ? 'var(--red)' : 'var(--amber)') + '">' + icon('timer', 12) + ' Reply in <span data-deadline="' + c.sla_deadline_at + '">' + left(mins) + '</span> or ' + inr(c.price) + ' auto-refunds</div></div>' +
          '<button class="btn sm" data-action="go" data-to="#/chat/' + c.id + '">Reply</button></div></div>';
      }).join('') : '') +
    (actives.length ? '<div class="sec-title">Active sessions</div><div class="card flat" style="padding:2px 14px">' + actives.map(function(c){ return chatListItem(c, me.id) }).join('') + '</div>' : '') +
    (!pendingReqs.length && !awaiting.length && !actives.length ? '<div class="empty"><div class="big">🌤️</div><div class="t">All clear</div><div class="d">New paid requests will appear here the moment a client pays.</div></div>' : '') +
    '<div class="card" style="display:flex;align-items:center;gap:11px">' + icon('eye', 20) + '<div style="flex:1"><b style="font-size:13.5px">Your public profile</b><div class="tiny">What clients see before paying ' + (p.price ? inr(p.price) : 'you') + '</div></div><button class="btn xs ghost" data-action="go" data-to="#/expert/' + me.id + '">Preview</button></div>';
  return shell(inner, { nav: 'seller', tab: 'home' });
}

/* ---------- WALLET ---------- */
function vWallet(){
  var me = sessionUser(), p = prof(me.id);
  var d = C.sellerWallet;
  if (!p) return shell('<div class="empty"><div class="t">No expert profile yet</div></div>', { nav: 'seller', tab: 'wallet' });
  if (!d) return shell(spinner('Loading wallet…'), { nav: 'seller', tab: 'wallet', title: 'Wallet' });
  var w = d.wallet;
  var kycOk = p.kyc_status === 'verified';
  var inner =
    '<div class="card pad-lg" style="background:linear-gradient(150deg,var(--navy) 0%,#27439E 100%);border:none;color:#fff">' +
      '<div class="tiny" style="color:#9FB2E8;font-weight:700;letter-spacing:.05em">AVAILABLE TO WITHDRAW</div>' +
      '<div style="font-family:var(--display);font-weight:800;font-size:34px;letter-spacing:-.03em;margin-top:4px" class="money">' + inr(w.available) + '</div>' +
      '<div style="display:flex;gap:16px;margin-top:10px;font-size:12px;color:#C6D2F5"><span>' + icon('clock', 13) + ' ' + inr(w.pending) + ' in escrow</span><span>' + icon('chart', 13) + ' ' + inr(w.lifetime) + ' lifetime</span></div>' +
      '<div style="display:flex;gap:9px;margin-top:16px">' +
        '<button class="btn" style="background:#fff;color:var(--navy);flex:1" data-action="payout-modal" ' + (w.available >= 100 && kycOk ? '' : 'disabled') + '>Request payout</button>' +
        '<button class="btn ghost" style="background:rgba(255,255,255,.1);border-color:rgba(255,255,255,.25);color:#fff" data-action="statement">' + icon('download', 16) + ' Statement</button></div></div>' +
    (!kycOk ? '<div class="card" style="border-color:#F3D9A4;background:#FFFDF6"><div class="h3" style="display:flex;gap:8px;align-items:center">' + icon('idcard', 18) + ' KYC ' + (p.kyc_status === 'pending' ? 'under review' : 'required for payouts') + '</div>' +
      (p.kyc_status === 'pending' ? '<p class="tiny" style="margin-top:6px">Your documents are with the verification team. You can keep earning — withdrawals unlock on approval.</p>'
        : '<p class="tiny" style="margin-top:6px">RBI norms require identity verification before money leaves the platform. Takes 2 minutes.</p><button class="btn sm block" style="margin-top:10px" data-action="go" data-to="#/s/profile">Complete KYC →</button>') + '</div>' : '') +
    (d.payouts.length ? '<div class="card"><div class="h3" style="margin-bottom:4px">Payouts</div>' + d.payouts.map(function(x){
      var pm = { requested: ['amber','Processing'], paid: ['green','Paid'], rejected: ['red','Rejected'] }[x.status];
      return '<div class="rowitem" style="cursor:default"><span class="nic" style="background:var(--green-bg);color:var(--green);width:38px;height:38px;border-radius:12px;display:flex;align-items:center;justify-content:center">' + icon('bank', 17) + '</span>' +
        '<div style="flex:1"><div class="rt money">' + inr(x.amount) + '</div><div class="rs">' + esc(x.method) + (x.bank_ref ? ' · ' + x.bank_ref : '') + '</div></div>' +
        '<div class="rend"><span class="pill ' + pm[0] + '">' + pm[1] + '</span><div class="tiny" style="margin-top:3px">' + rel(x.requested_at) + '</div></div></div>';
    }).join('') + '</div>' : '') +
    '<div class="card"><div class="h3" style="margin-bottom:4px">Transactions</div>' +
      (d.transactions.length ? d.transactions.map(function(tid){
        var t = C.txs[tid]; if (!t) return '';
        var cu = user(t.client_id);
        return '<div class="rowitem" data-action="invoice" data-id="' + t.id + '">' + avatarHtml(cu, 38) +
          '<div style="flex:1;min-width:0"><div class="rt">' + esc(cu ? cu.name : 'Client') + (t.mode === 'simulated' ? ' <span class="pill gray">sim</span>' : '') + '</div><div class="rs">' + dshort(t.created_at) + ' · ' + esc(t.invoice_no || '') + ' · gross ' + inr(t.gross) + '</div></div>' +
          '<div class="rend"><div class="rt money" style="justify-content:flex-end;color:' + (t.status === 'refunded' ? 'var(--faint)' : 'var(--ink)') + '">' + (t.status === 'refunded' ? '—' : '+' + inr(t.net)) + '</div>' + txPill(t) + '</div></div>';
      }).join('') : '<div class="tiny" style="padding:10px 0">No transactions yet.</div>') +
      '<div class="tiny" style="margin-top:8px">Tap any transaction for its auto-generated GST invoice. 25% platform fee is deducted at source.</div></div>';
  return shell(inner, { nav: 'seller', tab: 'wallet', title: 'Wallet' });
}
function openPayoutModal(){
  var d = C.sellerWallet; if (!d) return;
  var w = d.wallet;
  var kyc = d.kycRec || {};
  modal('<div class="sh-title">Request payout</div>' +
    '<div class="kv"><span>Available balance</span><b class="money">' + inr(w.available) + '</b></div>' +
    '<div class="field" style="margin-top:10px"><label>Amount (₹)</label><input class="input" id="po-amt" type="number" min="100" max="' + w.available + '" value="' + w.available + '"></div>' +
    '<div class="field"><label>Payout method</label><select class="input" id="po-method">' +
      (kyc.upi ? '<option>UPI · ' + esc(kyc.upi) + '</option>' : '') +
      '<option>Bank account on file</option></select>' +
      '<div class="hint">Changing payout details triggers re-verification.</div></div>' +
    '<button class="btn block" data-action="po-submit">Submit request</button>' +
    '<p class="tiny center" style="margin-top:10px">Payouts are approved by the platform, typically within 1 business day.</p>');
}

/* ---------- SELLER PROFILE + KYC ---------- */
function vSellerProfile(){
  var me = sessionUser(), p = prof(me.id);
  if (!p) return shell('<div class="card pad-lg center"><div class="h2">Set up your expert profile</div><button class="btn block" style="margin-top:12px" data-action="become-seller">Start</button></div>', { nav: 'seller', tab: 'profile' });
  var kyc = C.kyc[me.id];
  var isAlsoClient = (me.roles || []).indexOf('client') >= 0;
  var kycPill = { verified: '<span class="pill green">Verified</span>', pending: '<span class="pill amber">Under review</span>', rejected: '<span class="pill red">Rejected</span>', none: '<span class="pill gray">Not submitted</span>' }[p.kyc_status] || '<span class="pill gray">Not submitted</span>';
  var inds = C.industries.length ? C.industries : [p.industry];
  var inner =
    '<div class="chatbanner blue" style="margin:0">' + icon('sparkle', 16) + '<span><b>Fully self-service.</b> Every field below is editable anytime, no admin approval — except payout details, which trigger re-verification.</span></div>' +
    '<div class="card"><div class="h3" style="margin-bottom:10px">Public profile</div>' +
      '<div class="field"><label>Headline</label><input class="input" id="sp-head" value="' + esc(p.headline) + '"></div>' +
      '<div class="field"><label>Bio</label><textarea class="input" id="sp-bio">' + esc(p.bio) + '</textarea></div>' +
      '<div class="field"><label>Industry</label><select class="input" id="sp-ind">' + inds.map(function(i){ return '<option' + (i === p.industry ? ' selected' : '') + '>' + i + '</option>' }).join('') + '</select></div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div class="field"><label>Years experience</label><input class="input" id="sp-years" type="number" value="' + p.years + '"></div>' +
      '<div class="field"><label>Company</label><input class="input" id="sp-company" value="' + esc(p.company || '') + '"></div></div>' +
      '<div class="field" style="margin-bottom:4px"><label>Languages (comma separated)</label><input class="input" id="sp-langs" value="' + esc((p.languages || []).join(', ')) + '"></div></div>' +
    '<div class="card"><div class="h3" style="margin-bottom:2px">Pricing — you keep 75%</div>' +
      '<p class="tiny" style="margin-bottom:12px">Tier presets are suggestions, not limits. Charge anything — no ceiling. v1 uses per-session pricing.</p>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
        '<div class="pricecard' + (p.price === 1000 ? ' on' : '') + '" data-action="sp-price" data-p="1000">' + (p.experience_tier !== 'established' ? '<span class="sugg">SUGGESTED</span>' : '') + '<div class="pc-t">Starter</div><div class="pc-d">New / early-stage</div><div class="pc-p">₹1,000</div></div>' +
        '<div class="pricecard' + (p.price === 2000 ? ' on' : '') + '" data-action="sp-price" data-p="2000">' + (p.experience_tier === 'established' ? '<span class="sugg">SUGGESTED</span>' : '') + '<div class="pc-t">Established</div><div class="pc-d">5+ yrs / proven revenue</div><div class="pc-p">₹2,000</div></div>' +
      '</div>' +
      '<div class="field" style="margin-top:10px;margin-bottom:6px"><label>Custom price per session (₹)</label><input class="input" id="sp-price" type="number" min="0" step="100" value="' + p.price + '"><div class="hint">You earn ' + inr(Math.round(p.price * 0.75)) + ' per session at the current price.</div></div>' +
      '<div class="togglerow"><span><span class="t">Offer free sessions too</span><div class="d">Builds reviews & visibility — no commission on free chats</div></span><span class="switch' + (p.is_free_available ? ' on' : '') + '" data-action="sp-free"></span></div></div>' +
    '<div class="card"><div class="h3" style="margin-bottom:10px">Availability & control</div>' +
      '<div class="field"><label>Response-time SLA (shown before clients pay)</label><select class="input" id="sp-sla">' +
        [[2,'Within 2 hours'],[4,'Within 4 hours'],[24,'Within 24 hours'],[72,'Within 3 days']].map(function(s){ return '<option value="' + s[0] + '"' + (p.sla_hours === s[0] ? ' selected' : '') + '>' + s[1] + '</option>' }).join('') + '</select>' +
        '<div class="hint">Miss it → client auto-refunds & your SLA score drops.</div></div>' +
      '<div class="field"><label>Max concurrent active chats</label><input class="input" id="sp-maxc" type="number" min="1" max="20" value="' + p.max_concurrent + '"></div>' +
      '<div class="togglerow"><span><span class="t">Manually approve each request</span><div class="d">Accept / decline before chat unlocks · instant refund on decline</div></span><span class="switch' + (p.requires_manual_approval ? ' on' : '') + '" data-action="sp-approval"></span></div></div>' +
    '<button class="btn block" data-action="sp-save">Save profile changes</button>' +
    '<div class="card"><div style="display:flex;align-items:center;justify-content:space-between"><div class="h3">KYC & payout details</div>' + kycPill + '</div>' +
      (kyc ? '<div class="kv" style="margin-top:8px"><span>PAN</span><b class="mono">' + esc(kyc.pan || '') + '</b></div>' +
             (kyc.gstin ? '<div class="kv"><span>GSTIN</span><b class="mono">' + esc(kyc.gstin) + '</b></div>' : '') +
             (kyc.upi ? '<div class="kv"><span>UPI</span><b class="mono">' + esc(kyc.upi) + '</b></div>' : '') : '') +
      (p.kyc_status === 'pending' ? '<p class="tiny" style="margin-top:8px">Verification in progress — the team reviews within 24h.</p>'
        : p.kyc_status === 'verified' ? '<p class="tiny" style="margin-top:8px">Verified — payouts enabled. Re-submit below if your details change.</p>' : '') +
      (p.kyc_status !== 'pending' ? '<div style="margin-top:10px"><div class="field"><label>PAN</label><input class="input" id="sp-pan" placeholder="ABCDE1234F" style="text-transform:uppercase" maxlength="10" value="' + esc(kyc ? kyc.pan || '' : '') + '"></div>' +
        '<div class="field"><label>GSTIN (optional)</label><input class="input" id="sp-gstin" placeholder="27ABCDE1234F1Z5" value="' + esc(kyc ? kyc.gstin || '' : '') + '"></div>' +
        '<div class="field"><label>UPI for payouts</label><input class="input" id="sp-kupi" placeholder="you@upi" value="' + esc(kyc ? kyc.upi || '' : '') + '"></div>' +
        '<button class="btn sm block" data-action="sp-kyc-submit">' + (kyc ? 'Re-submit for verification' : 'Submit for verification') + '</button></div>' : '') + '</div>' +
    '<div class="card" style="display:flex;align-items:center;gap:11px">' + icon('eye', 20) + '<div style="flex:1"><b style="font-size:13.5px">Preview public profile</b><div class="tiny">Exactly what clients see</div></div><button class="btn xs ghost" data-action="go" data-to="#/expert/' + me.id + '">Open</button></div>' +
    (isAlsoClient ? '<button class="btn dark block" data-action="switch-role" data-role="client">' + icon('search', 17) + ' Switch to client view</button>'
      : '<button class="btn dark block" data-action="add-client-role">' + icon('search', 17) + ' Also buy advice — enable client mode</button>') +
    '<button class="btn ghost block" data-action="logout">' + icon('logout', 16) + ' Log out</button>';
  return shell(inner, { nav: 'seller', tab: 'profile', title: 'Expert profile' });
}

/* ================= ADMIN ================= */
function vAdmin(tab){
  tab = tab || 'overview';
  var d = C.admin[tab];
  var items = [
    ['overview','chart','Overview'], ['transactions','pay','Transactions'], ['users','users','Users'],
    ['kyc','idcard','KYC queue'], ['payouts','bank','Payouts'], ['disputes','scale','Disputes'],
    ['moderation','flag','Moderation'], ['sla','timer','SLA compliance'], ['settings','settings','Settings']
  ];
  var side = '<div class="sidebar"><div class="slogo"><span class="mark" style="width:28px;height:28px;border-radius:8px;background:linear-gradient(135deg,var(--brand),#6A88F7);display:inline-flex;align-items:center;justify-content:center;font-size:14px">b</span> busicon <span class="pill" style="background:rgba(255,255,255,.14);color:#C6D2F5;font-size:9px">ADMIN</span></div>' +
    items.map(function(it){ return '<button class="nav' + (tab === it[0] ? ' on' : '') + '" data-action="go" data-to="#/a/' + it[0] + '">' + icon(it[1], 18) + it[2] + '</button>' }).join('') +
    '<div style="flex:1"></div><button class="nav" data-action="logout">' + icon('logout', 18) + ' Log out</button></div>';
  var mob = '<div class="mobile-admin-tabs">' + items.map(function(it){ return '<button class="chip' + (tab === it[0] ? ' on' : '') + '" data-action="go" data-to="#/a/' + it[0] + '">' + it[2] + '</button>' }).join('') + '</div>';
  var body = d ? ({ overview: aOverview, transactions: aTransactions, users: aUsers, kyc: aKyc, payouts: aPayouts, disputes: aDisputes, moderation: aModeration, sla: aSla, settings: aSettings }[tab])(d) : spinner('Loading…');
  return '<div class="admin-shell">' + side + '<div style="flex:1;min-width:0;display:flex;flex-direction:column">' + mob + '<div class="admin-main">' + body + '</div></div></div>';
}

function aOverview(d){
  var s = d.stats;
  var maxG = Math.max.apply(null, d.series.map(function(x){ return x.g }).concat([1]));
  var W = 720, H = 170, bw = W / 30;
  var bars = d.series.map(function(x, i){
    var gh = Math.round(x.g / maxG * 130), fh = Math.round(x.f / maxG * 130);
    var px = Math.round(i * bw + 3);
    return '<rect x="' + px + '" y="' + (150 - gh) + '" width="' + Math.round(bw - 6) + '" height="' + gh + '" rx="3" fill="#D9E2FB"><title>GMV ' + inr(x.g) + '</title></rect>' +
           '<rect x="' + px + '" y="' + (150 - fh) + '" width="' + Math.round(bw - 6) + '" height="' + fh + '" rx="3" fill="#3B5BDB"><title>Commission ' + inr(x.f) + '</title></rect>';
  }).join('');
  var catMax = d.cats.length ? d.cats[0].v : 1;
  return '<div class="admin-head"><div><div class="h1">Platform overview</div><div class="sub">Commission engine: 25% of every paid session, split automatically at payment</div></div>' +
      '<a class="btn ghost sm" style="text-decoration:none" href="/api/admin/transactions?format=csv" target="_blank">' + icon('download', 15) + ' Export ledger</a></div>' +
    '<div class="agrid">' +
      '<div class="stat hero"><div class="k">Commission · 30d</div><div class="v money">' + inr(s.month.f) + '</div><div class="s">today ' + inr(s.today.f) + ' · 7d ' + inr(s.week.f) + '</div></div>' +
      '<div class="stat"><div class="k">GMV · 30d</div><div class="v money">' + inr(s.month.g) + '</div><div class="s">all-time ' + inr(s.all.g) + '</div></div>' +
      '<div class="stat"><div class="k">In escrow now</div><div class="v money">' + inr(s.escrow) + '</div><div class="s">held until sessions complete</div></div>' +
      '<div class="stat"><div class="k">Refunded (trust cost)</div><div class="v money">' + inr(s.refunded) + '</div><div class="s">SLA misses & disputes</div></div>' +
      '<div class="stat"><div class="k">Users</div><div class="v">' + s.users + '</div><div class="s">' + s.sellers + ' experts listed</div></div></div>' +
    '<div class="card" style="margin-bottom:16px"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><div class="h3">Last 30 days</div>' +
      '<div style="display:flex;gap:14px;font-size:11.5px;font-weight:600;color:var(--muted)"><span><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:#D9E2FB;margin-right:5px"></span>GMV</span><span><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:#3B5BDB;margin-right:5px"></span>Commission (25%)</span></div></div>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block">' + bars + '<line x1="0" y1="150.5" x2="' + W + '" y2="150.5" stroke="#E5E9F2"/></svg></div>' +
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px">' +
      '<div class="card"><div class="h3" style="margin-bottom:6px">Top-earning experts</div>' +
        (d.top.length ? d.top.map(function(x, i){ var u = user(x.id); return '<div class="rowitem" style="cursor:default"><span style="width:20px;font-weight:800;color:var(--faint)">' + (i + 1) + '</span>' + avatarHtml(u, 34) + '<div style="flex:1"><div class="rt">' + esc(u ? u.name : '') + '</div><div class="rs">' + esc(prof(x.id) ? prof(x.id).industry : '') + '</div></div><b class="money">' + inr(x.v) + '</b></div>' }).join('') : '<div class="tiny" style="padding:8px 0">No transactions yet.</div>') + '</div>' +
      '<div class="card"><div class="h3" style="margin-bottom:10px">Category performance (GMV)</div>' +
        (d.cats.length ? d.cats.slice(0, 7).map(function(x){ return '<div style="margin-bottom:11px"><div style="display:flex;justify-content:space-between;font-size:12px;font-weight:600;margin-bottom:4px"><span>' + esc(x.k) + '</span><span class="money">' + inr(x.v) + '</span></div><div style="background:#EEF1F6;border-radius:4px"><div class="bar-h" style="width:' + Math.max(4, Math.round(x.v / catMax * 100)) + '%"></div></div></div>' }).join('') : '<div class="tiny" style="padding:8px 0">Charts fill in as sessions happen.</div>') + '</div></div>';
}

function aTransactions(d){
  var q = (C.admFilter.txq || '').toLowerCase();
  var rows = d.transactions.map(function(id){ return C.txs[id] }).filter(Boolean);
  if (C.admFilter.txStatus !== 'all') rows = rows.filter(function(t){ return t.status === C.admFilter.txStatus });
  if (q) rows = rows.filter(function(t){
    var c = user(t.client_id), s = user(t.seller_id);
    return (t.id + ' ' + (t.gateway_ref || '') + ' ' + (t.invoice_no || '') + ' ' + (c ? c.name : '') + ' ' + (s ? s.name : '')).toLowerCase().indexOf(q) >= 0;
  });
  var totals = rows.reduce(function(a, t){ if (t.status !== 'refunded'){ a.g += t.gross; a.f += t.fee } return a }, { g: 0, f: 0 });
  return '<div class="admin-head"><div><div class="h1">Transaction ledger</div><div class="sub">' + rows.length + ' transactions · GMV ' + inr(totals.g) + ' · commission ' + inr(totals.f) + '</div></div>' +
      '<a class="btn ghost sm" style="text-decoration:none" href="/api/admin/transactions?format=csv" target="_blank">' + icon('download', 15) + ' Export CSV</a></div>' +
    '<div style="display:flex;gap:9px;margin-bottom:13px;flex-wrap:wrap">' +
      '<div class="search" style="flex:1;min-width:200px;padding:8px 12px">' + icon('search', 16) + '<input id="adm-txq" data-input="adm-txq" placeholder="Search txn, ref, invoice, name…" value="' + esc(C.admFilter.txq || '') + '"></div>' +
      ['all','held','released','refunded'].map(function(s){ return '<button class="chip' + (C.admFilter.txStatus === s ? ' on' : '') + '" data-action="adm-txstatus" data-v="' + s + '">' + s[0].toUpperCase() + s.slice(1) + '</button>' }).join('') + '</div>' +
    '<div class="table-wrap"><table class="tbl"><thead><tr><th>Txn / invoice</th><th>Date</th><th>Client</th><th>Expert</th><th>Gross</th><th>Fee 25%</th><th>Net 75%</th><th>Mode</th><th>Status</th></tr></thead><tbody>' +
    rows.slice(0, 80).map(function(t){
      var c = user(t.client_id), s = user(t.seller_id);
      return '<tr class="click" data-action="invoice" data-id="' + t.id + '"><td><b>' + t.id.slice(0, 12) + '</b><div class="tiny">' + esc(t.invoice_no || '') + '</div></td><td>' + dshort(t.created_at) + '<div class="tiny">' + tHM(t.created_at) + '</div></td>' +
        '<td>' + esc(c ? c.name : '—') + '</td><td>' + esc(s ? s.name : '—') + '</td>' +
        '<td class="money">' + inr(t.gross) + '</td><td class="money" style="color:var(--brand);font-weight:700">' + inr(t.fee) + '</td><td class="money">' + inr(t.net) + '</td>' +
        '<td><span class="pill ' + (t.mode === 'razorpay' ? 'blue' : 'gray') + '">' + t.mode + '</span></td><td>' + txPill(t) + '</td></tr>';
    }).join('') + '</tbody></table></div>' +
    (rows.length ? '' : '<div class="empty"><div class="big">🧾</div><div class="t">No transactions yet</div></div>');
}

function aUsers(d){
  var q = (C.admFilter.userq || '').toLowerCase();
  var list = d.users.map(function(id){ return user(id) }).filter(function(u){ return u && (u.roles || []).indexOf('admin') < 0 });
  if (q) list = list.filter(function(u){ return (u.name + ' ' + (u.email || '') + ' ' + u.roles.join(' ')).toLowerCase().indexOf(q) >= 0 });
  return '<div class="admin-head"><div><div class="h1">User management</div><div class="sub">View, verify, feature and suspend experts & clients</div></div></div>' +
    '<div class="search" style="margin-bottom:13px;padding:8px 12px">' + icon('search', 16) + '<input id="adm-userq" data-input="adm-userq" placeholder="Search users…" value="' + esc(C.admFilter.userq || '') + '"></div>' +
    '<div class="table-wrap"><table class="tbl"><thead><tr><th>User</th><th>Roles</th><th>Joined</th><th>Signals</th><th>Actions</th></tr></thead><tbody>' +
    list.map(function(u){
      var p = prof(u.id);
      return '<tr><td><div style="display:flex;align-items:center;gap:9px">' + avatarHtml(u, 32) + '<div><b>' + esc(u.name) + '</b><div class="tiny">' + esc(u.email || '') + '</div></div></div></td>' +
        '<td>' + u.roles.map(function(r){ return '<span class="pill ' + (r === 'seller' ? 'blue' : 'gray') + '" style="margin-right:4px">' + r + '</span>' }).join('') + '</td>' +
        '<td>' + dshort(u.created_at) + '</td>' +
        '<td>' + (p ? (p.verified ? '<span class="pill green">Verified</span> ' : '') + (p.featured ? '<span class="pill gold">Featured</span> ' : '') + (p.downranked ? '<span class="pill red">Downranked</span> ' : '') + '<span class="tiny">' + p.total_sessions + ' sessions · ' + (p.rating_count ? Number(p.rating_avg).toFixed(1) + '★' : 'no ratings') + '</span>' : '<span class="tiny">—</span>') +
          (u.status === 'suspended' ? ' <span class="pill red">Suspended</span>' : '') + '</td>' +
        '<td><div style="display:flex;gap:6px;flex-wrap:wrap">' +
          (p ? '<button class="btn xs ghost" data-action="adm-toggle" data-id="' + u.id + '" data-f="verify">' + (p.verified ? 'Unverify' : 'Verify') + '</button>' +
               '<button class="btn xs ghost" data-action="adm-toggle" data-id="' + u.id + '" data-f="feature">' + (p.featured ? 'Unfeature' : 'Feature') + '</button>' : '') +
          '<button class="btn xs ' + (u.status === 'active' ? 'danger soft' : 'green') + '" data-action="adm-toggle" data-id="' + u.id + '" data-f="suspend">' + (u.status === 'active' ? 'Suspend' : 'Activate') + '</button></div></td></tr>';
    }).join('') + '</tbody></table></div>';
}

function aKyc(d){
  var recs = d.kyc.map(function(uid){ return C.kyc[uid] }).filter(Boolean);
  var pending = recs.filter(function(r){ return r.status === 'pending' });
  var done = recs.filter(function(r){ return r.status !== 'pending' }).slice(0, 12);
  function row(r, actions){
    var u = user(r.user_id);
    return '<tr><td><div style="display:flex;align-items:center;gap:9px">' + avatarHtml(u, 32) + '<div><b>' + esc(u ? u.name : r.user_id) + '</b><div class="tiny">submitted ' + rel(r.submitted_at) + '</div></div></div></td>' +
      '<td class="mono">' + esc(r.pan || '—') + '</td><td class="mono">' + esc(r.gstin || '—') + '</td><td class="mono">' + esc(r.upi || '—') + '</td>' +
      '<td>' + (actions ? '<div style="display:flex;gap:6px"><button class="btn xs green" data-action="adm-kyc" data-id="' + r.user_id + '" data-ok="1">Approve</button><button class="btn xs danger soft" data-action="adm-kyc" data-id="' + r.user_id + '" data-ok="0">Reject</button></div>' :
        (r.status === 'verified' ? '<span class="pill green">Verified</span>' : '<span class="pill red">Rejected</span>')) + '</td></tr>';
  }
  return '<div class="admin-head"><div><div class="h1">KYC approval queue</div><div class="sub">Payouts unlock only after verification — KYC/AML requirement before money leaves the platform</div></div></div>' +
    (pending.length ? '<div class="table-wrap" style="margin-bottom:18px"><table class="tbl"><thead><tr><th>Expert</th><th>PAN</th><th>GSTIN</th><th>UPI</th><th>Decision</th></tr></thead><tbody>' + pending.map(function(r){ return row(r, true) }).join('') + '</tbody></table></div>'
      : '<div class="card" style="margin-bottom:18px"><div class="empty" style="padding:24px"><div class="big">✅</div><div class="t">Queue clear</div><div class="d">New submissions appear here instantly.</div></div></div>') +
    (done.length ? '<div class="h3" style="margin-bottom:9px">Recently processed</div><div class="table-wrap"><table class="tbl"><thead><tr><th>Expert</th><th>PAN</th><th>GSTIN</th><th>UPI</th><th>Status</th></tr></thead><tbody>' + done.map(function(r){ return row(r, false) }).join('') + '</tbody></table></div>' : '');
}

function aPayouts(d){
  var all = d.payouts;
  var reqs = all.filter(function(p){ return p.status === 'requested' });
  var hist = all.filter(function(p){ return p.status !== 'requested' }).slice(0, 15);
  function row(p, act){
    var u = user(p.seller_id);
    var w = d.wallets[p.seller_id];
    return '<tr><td><div style="display:flex;align-items:center;gap:9px">' + avatarHtml(u, 32) + '<div><b>' + esc(u ? u.name : '') + '</b>' + (w ? '<div class="tiny">available ' + inr(w.available) + '</div>' : '') + '</div></div></td>' +
      '<td class="money"><b>' + inr(p.amount) + '</b></td><td>' + esc(p.method) + '</td><td>' + rel(p.requested_at) + '</td>' +
      '<td>' + (act ? '<div style="display:flex;gap:6px"><button class="btn xs green" data-action="adm-payout" data-id="' + p.id + '" data-ok="1">Approve & pay</button><button class="btn xs danger soft" data-action="adm-payout" data-id="' + p.id + '" data-ok="0">Reject</button></div>'
        : (p.status === 'paid' ? '<span class="pill green">Paid</span> <span class="tiny mono">' + (p.bank_ref || '') + '</span>' : '<span class="pill red">Rejected</span>')) + '</td></tr>';
  }
  return '<div class="admin-head"><div><div class="h1">Payout management</div><div class="sub">Approve or reject expert withdrawals · pay via your bank/UPI, then mark paid (RazorpayX automation is a later step)</div></div></div>' +
    (reqs.length ? '<div class="table-wrap" style="margin-bottom:18px"><table class="tbl"><thead><tr><th>Expert</th><th>Amount</th><th>Method</th><th>Requested</th><th>Decision</th></tr></thead><tbody>' + reqs.map(function(p){ return row(p, true) }).join('') + '</tbody></table></div>'
      : '<div class="card" style="margin-bottom:18px"><div class="empty" style="padding:24px"><div class="big">🏦</div><div class="t">No pending requests</div></div></div>') +
    (hist.length ? '<div class="h3" style="margin-bottom:9px">History</div><div class="table-wrap"><table class="tbl"><thead><tr><th>Expert</th><th>Amount</th><th>Method</th><th>Requested</th><th>Status</th></tr></thead><tbody>' + hist.map(function(p){ return row(p, false) }).join('') + '</tbody></table></div>' : '');
}

function aDisputes(d){
  function card(dp){
    var ch = chatById(dp.chat_id), tx = ch ? txOfChat(ch) : null;
    var cu = ch ? user(ch.client_id) : null, su = ch ? user(ch.seller_id) : null;
    return '<div class="card" style="margin-bottom:13px"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">' +
      '<div><b>' + dp.id.slice(0, 10) + '</b> · <span class="tiny">raised ' + rel(dp.created_at) + ' by ' + esc(user(dp.raised_by) ? user(dp.raised_by).name : '—') + '</span>' +
      '<div style="display:flex;align-items:center;gap:8px;margin-top:8px">' + (cu ? avatarHtml(cu, 28) : '') + '<span class="tiny"><b>' + esc(cu ? cu.name : '') + '</b> vs <b>' + esc(su ? su.name : '') + '</b>' + (tx ? ' · ' + inr(tx.gross) + ' ' + tx.status : '') + '</span></div>' +
      '<p style="font-size:13px;margin-top:9px;color:#3C4657">“' + esc(dp.reason) + '”</p></div>' +
      '<div style="display:flex;flex-direction:column;gap:7px;min-width:170px">' +
        (dp.status === 'open' ? '<button class="btn sm ghost" data-action="go" data-to="#/chat/' + dp.chat_id + '">' + icon('eye', 14) + ' Review full chat</button>' +
          '<button class="btn sm danger soft" data-action="adm-dispute" data-id="' + dp.id + '" data-o="refund">Refund client</button>' +
          '<button class="btn sm green" data-action="adm-dispute" data-id="' + dp.id + '" data-o="release">Release to expert</button>'
        : '<span class="pill ' + (dp.status === 'refunded' ? 'red' : 'green') + '" style="align-self:flex-end">' + (dp.status === 'refunded' ? 'Refunded client' : 'Released to expert') + '</span>') +
      '</div></div></div>';
  }
  var open = d.disputes.filter(function(x){ return x.status === 'open' });
  var closed = d.disputes.filter(function(x){ return x.status !== 'open' });
  return '<div class="admin-head"><div><div class="h1">Dispute resolution</div><div class="sub">Funds stay frozen in escrow until you decide — refunds go back through Razorpay automatically</div></div></div>' +
    (open.length ? open.map(card).join('') : '<div class="card" style="margin-bottom:14px"><div class="empty" style="padding:24px"><div class="big">🕊️</div><div class="t">No open disputes</div></div></div>') +
    (closed.length ? '<div class="h3" style="margin:6px 0 10px">Resolved</div>' + closed.map(card).join('') : '');
}

function aModeration(d){
  function card(f){
    var c = d.content[f.id] || {};
    var who = user(c.by);
    return '<div class="card" style="margin-bottom:13px"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">' +
      '<div style="flex:1;min-width:220px"><span class="pill ' + (f.type === 'message' ? 'amber' : 'blue') + '">' + (f.type === 'message' ? 'Flagged message' : 'Flagged review') + '</span> <span class="tiny">' + rel(f.created_at) + (who ? ' · by ' + esc(who.name) : '') + '</span>' +
      '<p style="font-size:13px;margin-top:9px;color:#3C4657">“' + esc(c.text || '') + '”</p>' +
      '<div class="tiny" style="margin-top:5px">' + esc(f.reason) + (f.chat_id ? ' · <b data-action="go" data-to="#/chat/' + f.chat_id + '" style="cursor:pointer;color:var(--brand)">open chat</b>' : '') + '</div></div>' +
      (f.status === 'open' ? '<div style="display:flex;flex-direction:column;gap:7px;min-width:150px">' +
        '<button class="btn sm ghost" data-action="adm-flag" data-id="' + f.id + '" data-o="dismiss">Dismiss</button>' +
        '<button class="btn sm danger soft" data-action="adm-flag" data-id="' + f.id + '" data-o="remove">Remove content</button></div>'
      : '<span class="pill gray" style="align-self:flex-start">' + (f.status === 'dismissed' ? 'Dismissed' : 'Content removed') + '</span>') + '</div></div>';
  }
  var open = d.flags.filter(function(f){ return f.status === 'open' });
  var closed = d.flags.filter(function(f){ return f.status !== 'open' }).slice(0, 8);
  return '<div class="admin-head"><div><div class="h1">Content moderation</div><div class="sub">Auto-detected contact sharing (anti-disintermediation) + user reports</div></div></div>' +
    (open.length ? open.map(card).join('') : '<div class="card" style="margin-bottom:14px"><div class="empty" style="padding:24px"><div class="big">🧹</div><div class="t">Nothing flagged</div></div></div>') +
    (closed.length ? '<div class="h3" style="margin:6px 0 10px">Recently handled</div>' + closed.map(card).join('') : '');
}

function aSla(d){
  var rows = d.profiles.map(function(uid){ return prof(uid) }).filter(Boolean).map(function(p){
    var total = p.total_sessions + p.sla_miss_count;
    return { p: p, rate: total ? p.sla_miss_count / total : 0, total: total };
  }).sort(function(a, b){ return b.rate - a.rate || b.p.sla_miss_count - a.p.sla_miss_count });
  return '<div class="admin-head"><div><div class="h1">SLA compliance</div><div class="sub">Sellers who miss their stated response window trigger auto-refunds and can be down-ranked in search</div></div></div>' +
    '<div class="table-wrap"><table class="tbl"><thead><tr><th>Expert</th><th>Stated SLA</th><th>Sessions</th><th>Misses</th><th>Miss rate</th><th>Search ranking</th></tr></thead><tbody>' +
    rows.map(function(r){
      var u = user(r.p.user_id);
      var pct = Math.round(r.rate * 100);
      return '<tr><td><div style="display:flex;align-items:center;gap:9px">' + avatarHtml(u, 32) + '<b>' + esc(u ? u.name : '') + '</b></div></td>' +
        '<td>' + slaLabel(r.p.sla_hours) + '</td><td>' + r.total + '</td>' +
        '<td>' + (r.p.sla_miss_count ? '<b style="color:var(--red)">' + r.p.sla_miss_count + '</b>' : '0') + '</td>' +
        '<td><div style="display:flex;align-items:center;gap:8px"><div style="width:70px;background:#EEF1F6;border-radius:4px"><div style="height:7px;border-radius:4px;width:' + Math.max(2, pct) + '%;background:' + (pct > 15 ? 'var(--red)' : pct > 5 ? 'var(--gold)' : 'var(--green)') + '"></div></div><span class="tiny">' + pct + '%</span></div></td>' +
        '<td><button class="btn xs ' + (r.p.downranked ? 'danger soft' : 'ghost') + '" data-action="adm-toggle" data-id="' + r.p.user_id + '" data-f="downrank">' + (r.p.downranked ? 'Down-ranked ↓ (undo)' : 'Down-rank') + '</button></td></tr>';
    }).join('') + '</tbody></table></div>';
}

/* ---------- admin settings + RAZORPAY CONNECT ---------- */
function aSettings(d){
  var s = d.platform, rz = d.razorpay;
  var rzCard;
  if (rz.connected){
    rzCard =
      '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px"><div class="h3" style="display:flex;align-items:center;gap:8px">' + icon('pay', 18) + ' Razorpay <span class="pill ' + (rz.mode === 'live' ? 'green' : 'blue') + '">' + rz.mode.toUpperCase() + ' MODE</span></div><span class="pill green">Connected</span></div>' +
      '<div class="kv" style="margin-top:10px"><span>Key ID</span><b class="mono">' + esc(rz.keyId) + '</b></div>' +
      '<div class="kv"><span>Key Secret</span><b class="mono">' + esc(rz.masked) + '</b></div>' +
      '<div class="kv"><span>Webhook secret</span><b>' + (rz.hasWebhookSecret ? 'Set ✓' : '<span style="color:var(--amber)">Not set — add it below for webhook safety</span>') + '</b></div>' +
      '<div class="kv"><span>Stored via</span><b>' + (rz.source === 'env' ? 'environment variables' : 'encrypted in database') + '</b></div>' +
      '<div class="card flat" style="margin-top:10px;padding:12px 14px"><div class="tiny" style="font-weight:700;letter-spacing:.04em;margin-bottom:5px">WEBHOOK URL — add in Razorpay Dashboard → Settings → Webhooks</div>' +
        '<div class="mono" style="font-size:11.5px;word-break:break-all;user-select:all">' + esc(d.webhookUrl) + '</div>' +
        '<div class="tiny" style="margin-top:6px">Events to enable: <b>payment.captured</b>, payment.failed, refund.processed</div></div>' +
      '<div style="display:flex;gap:8px;margin-top:12px">' +
        '<button class="btn sm ghost" data-action="rzp-test">Test connection</button>' +
        (rz.source === 'db' ? '<button class="btn sm danger soft" data-action="rzp-disconnect">Disconnect</button>' : '') + '</div>' +
      '<div class="divider" style="margin:14px 0"></div>' +
      '<div class="tiny" style="font-weight:700;margin-bottom:8px">Update keys (e.g. switching test → live)</div>' + rzForm();
  } else {
    rzCard =
      '<div style="display:flex;align-items:center;justify-content:space-between"><div class="h3" style="display:flex;align-items:center;gap:8px">' + icon('pay', 18) + ' Connect your Razorpay account</div><span class="pill amber">Simulation mode</span></div>' +
      '<p class="tiny" style="margin:8px 0 4px;line-height:1.6">Until connected, payments are <b>simulated</b> (clearly labeled, no money moves). To take real payments:</p>' +
      '<div style="font-size:12.5px;color:var(--muted);line-height:1.9;margin-bottom:10px">' +
        '1. Create a free account at <b>razorpay.com</b> (test mode works before business KYC).<br>' +
        '2. Dashboard → <b>Settings → API Keys → Generate Test Key</b>.<br>' +
        '3. Paste the Key ID + Secret here — the app validates them against the Razorpay API.<br>' +
        '4. Dashboard → <b>Settings → Webhooks → Add</b> the URL below, pick <b>payment.captured</b>, set a webhook secret and paste it here too.</div>' +
      '<div class="card flat" style="margin-bottom:12px;padding:12px 14px"><div class="tiny" style="font-weight:700;letter-spacing:.04em;margin-bottom:5px">YOUR WEBHOOK URL</div>' +
        '<div class="mono" style="font-size:11.5px;word-break:break-all;user-select:all">' + esc(d.webhookUrl) + '</div></div>' +
      rzForm();
  }
  return '<div class="admin-head"><div><div class="h1">Platform settings</div><div class="sub">Payments, trust & timing controls</div></div></div>' +
    '<div style="max-width:620px">' +
    '<div class="card" style="margin-bottom:14px">' + rzCard + '</div>' +
    '<div class="card" style="margin-bottom:14px"><div class="h3" style="margin-bottom:4px">Monetization</div>' +
      '<div class="kv"><span>Platform commission</span><b>' + s.feePct + '% (fixed — core business model)</b></div>' +
      '<div class="kv"><span>Seller share</span><b>' + (100 - s.feePct) + '%, credited to in-app wallet</b></div>' +
      '<div class="kv"><span>Currency</span><b>INR ₹</b></div></div>' +
    '<div class="card"><div class="h3" style="margin-bottom:10px">Trust & timing</div>' +
      '<div class="field"><label>When a seller misses their SLA</label><select class="input" id="set-sla"><option value="refund"' + (s.slaAction === 'refund' ? ' selected' : '') + '>Auto-refund the client immediately</option><option value="extend"' + (s.slaAction === 'extend' ? ' selected' : '') + '>Auto-extend once by 24h, then refund</option></select></div>' +
      '<div class="field"><label>Escrow auto-release after seller\'s first reply (hours)</label><input class="input" id="set-escrow" type="number" min="12" max="168" value="' + s.escrowReleaseHours + '"></div>' +
      '<div class="field" style="margin-bottom:6px"><label>Auto-close inactive sessions after (days)</label><input class="input" id="set-close" type="number" min="1" max="30" value="' + s.autoCloseDays + '"></div>' +
      '<div class="togglerow"><span><span class="t">Weekly scheduled auto-payouts</span><div class="d">Reminder workflow for sweeping available balances every Monday</div></span><span class="switch' + (s.weeklyAutoPayout ? ' on' : '') + '" data-action="set-autopayout"></span></div>' +
      '<button class="btn sm block" style="margin-top:10px" data-action="set-save">Save settings</button></div></div>';
}
function rzForm(){
  return '<div class="field"><label>Key ID</label><input class="input mono" id="rz-key" placeholder="rzp_test_XXXXXXXXXXXX"></div>' +
    '<div class="field"><label>Key Secret</label><input class="input mono" id="rz-secret" type="password" placeholder="••••••••••••••••"></div>' +
    '<div class="field"><label>Webhook Secret (recommended)</label><input class="input mono" id="rz-whsecret" type="password" placeholder="the secret you set in Razorpay → Webhooks"><div class="hint">Keys are validated against the Razorpay API, then stored AES-256-GCM encrypted in your own database.</div></div>' +
    '<button class="btn block" data-action="rzp-save">Validate & save keys</button>';
}
