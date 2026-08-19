/* Busicon SPA driver — router + loaders, actions, Razorpay checkout, polling. */
'use strict';

C.myReviewed = {};
C.admFilter = { txq: '', txStatus: 'all', userq: '' };

var NAV_SEQ = 0;
var CHAT_POLL = null;
var LASTROUTE = null;

/* ---------- Razorpay checkout.js loader ---------- */
var rzpScriptP = null;
function loadRzpScript(){
  if (window.Razorpay) return Promise.resolve();
  if (rzpScriptP) return rzpScriptP;
  rzpScriptP = new Promise(function(resolve, reject){
    var s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = resolve;
    s.onerror = function(){ rzpScriptP = null; reject(new Error('Could not load Razorpay checkout')); };
    document.head.appendChild(s);
  });
  return rzpScriptP;
}

/* ---------- render ---------- */
function render(){
  var wrap = document.getElementById('appwrap');
  var h = location.hash || '';
  var html = '', m;
  if (!C.booted){ return; }
  if (AU.step.indexOf('ob') === 0){ html = vAuth(); wrap.className = 'app'; }
  else if (!C.me){ html = vAuth(); wrap.className = 'app'; }
  else if (curRole() === 'admin' && !/^#\/chat\//.test(h)){
    wrap.className = 'app admin';
    html = vAdmin((h.match(/^#\/a\/(\w+)/) || [])[1] || 'overview');
  } else {
    wrap.className = 'app';
    if ((m = h.match(/^#\/expert\/(.+)$/))) html = vExpert(m[1]);
    else if ((m = h.match(/^#\/chat\/(.+)$/))) html = vChat(m[1]);
    else if (h === '#/chats') html = vChats();
    else if (curRole() === 'seller'){
      if (h === '#/s/wallet') html = vWallet();
      else if (h === '#/s/profile' || h === '#/me') html = vSellerProfile();
      else html = vSellerHome();
    } else {
      if (h === '#/me') html = vMe();
      else html = vDiscover();
    }
  }
  document.getElementById('app').innerHTML = html;
  var routeKey = (C.me ? C.me.id + ':' + C.role : 'auth:' + AU.step) + '|' + h;
  if (routeKey !== LASTROUTE){ LASTROUTE = routeKey; window.scrollTo(0, 0); }
  AFTER.splice(0).forEach(function(f){ try { f() } catch (e){} });
  if (FOCUS){
    var el = document.getElementById(FOCUS);
    if (el){ el.focus(); try { el.selectionStart = el.selectionEnd = el.value.length } catch (e){} }
  }
  try { renderBotWidget(); } catch (e){}
}
function go(to){
  closeModal();
  if (location.hash === to) navigate();
  else location.hash = to;
}

/* ---------- route data loaders ---------- */
async function navigate(){
  var seq = ++NAV_SEQ;
  var h = location.hash || '';
  if (CHAT_POLL){ clearInterval(CHAT_POLL); CHAT_POLL = null; }
  render();
  if (!C.me) return;
  try {
    var m;
    if (curRole() === 'admin' && !/^#\/chat\//.test(h)){
      var tab = (h.match(/^#\/a\/(\w+)/) || [])[1] || 'overview';
      await loadAdmin(tab);
    }
    else if ((m = h.match(/^#\/expert\/(.+)$/))) await loadExpertPage(m[1]);
    else if ((m = h.match(/^#\/chat\/(.+)$/))) await loadChat(m[1]);
    else if (h === '#/chats') await api('/api/chats');
    else if (curRole() === 'seller'){
      if (h === '#/s/wallet') await loadWallet();
      else if (h === '#/s/profile' || h === '#/me') await api('/api/me');
      else await loadSellerHome();
    } else {
      if (h === '#/me') await api('/api/me');
      else await api('/api/experts').then(function(j){ C.experts = (j.profiles || []).map(function(p){ return p.user_id }); });
    }
  } catch (err){
    if (seq === NAV_SEQ) toast(err.message, 'red');
  }
  if (seq === NAV_SEQ) render();
}
async function loadExpertPage(id){
  var j = await api('/api/experts/' + encodeURIComponent(id));
  C.expertPage = { id: id, reviews: j.reviews || [], viewer: j.viewer, capacity: j.capacity };
  if (C.experts.indexOf(id) < 0) C.experts.push(id);
}
async function loadChat(id){
  var j = await api('/api/chats/' + encodeURIComponent(id));
  C.myReviewed[id] = !!j.myReviewed;
  C.unread[id] = 0;
  startChatPoll(id);
}
function startChatPoll(id){
  if (CHAT_POLL) clearInterval(CHAT_POLL);
  CHAT_POLL = setInterval(async function(){
    if (document.hidden) return;
    var ch = chatById(id); if (!ch) return;
    var msgs = msgsOf(id);
    var since = msgs.length ? msgs[msgs.length - 1].sent_at : 0;
    var prevStatus = ch.status, prevRead = msgs.filter(function(m){ return m.read_at }).length;
    try {
      var j = await api('/api/chats/' + encodeURIComponent(id) + '/poll?since=' + since);
      var changed = (j.messages && j.messages.length) || (j.chats && j.chats[0] && j.chats[0].status !== prevStatus);
      var nowRead = msgsOf(id).filter(function(m){ return m.read_at }).length;
      if (changed || nowRead !== prevRead) render();
    } catch (e){}
  }, 4000);
}
async function loadSellerHome(){
  var j = await api('/api/seller/home');
  C.sellerHome = { chats: (j.chats || []).map(function(c){ return c.id }), firstMsgs: j.firstMsgs || {}, monthNet: j.monthNet, wallet: j.wallet, capacity: j.capacity };
}
async function loadWallet(){
  var j = await api('/api/seller/wallet');
  C.sellerWallet = { wallet: j.wallet, transactions: (j.transactions || []).map(function(t){ return t.id }), payouts: j.payouts || [], kycRec: (j.kyc && j.kyc[0]) || null };
}
async function loadAdmin(tab){
  var ep = { overview: '/api/admin/overview', transactions: '/api/admin/transactions', users: '/api/admin/users', kyc: '/api/admin/kyc', payouts: '/api/admin/payouts', disputes: '/api/admin/disputes', moderation: '/api/admin/flags', sla: '/api/admin/sla', settings: '/api/admin/settings' }[tab];
  var j = await api(ep);
  if (tab === 'overview') C.admin.overview = { stats: j.stats, series: j.series, top: j.top, cats: j.cats };
  else if (tab === 'transactions') C.admin.transactions = { transactions: (j.transactions || []).map(function(t){ return t.id }) };
  else if (tab === 'users') C.admin.users = { users: (j.users || []).map(function(u){ return u.id }) };
  else if (tab === 'kyc') C.admin.kyc = { kyc: (j.kyc || []).map(function(k){ return k.user_id }) };
  else if (tab === 'payouts') C.admin.payouts = { payouts: j.payouts || [], wallets: j.wallets || {} };
  else if (tab === 'disputes') C.admin.disputes = { disputes: j.disputes || [] };
  else if (tab === 'moderation') C.admin.moderation = { flags: j.flags || [], content: j.content || {} };
  else if (tab === 'sla') C.admin.sla = { profiles: (j.profiles || []).map(function(p){ return p.user_id }) };
  else if (tab === 'settings') C.admin.settings = { platform: j.platform, razorpay: j.razorpay, webhookUrl: j.webhookUrl };
}

/* ---------- form helpers ---------- */
function val(id){ var el = document.getElementById(id); return el ? el.value : ''; }
function switchOn(action){ var el = document.querySelector('[data-action="' + action + '"]'); return el ? el.classList.contains('on') : false; }
async function act(fn){
  try { await fn(); }
  catch (err){ toast(err.message, 'red'); }
}
function homeFor(role){ return role === 'admin' ? '#/a/overview' : role === 'seller' ? '#/s/home' : '#/discover'; }

/* ---------- ACTIONS ---------- */
var ACTIONS = {
  'go': function(d){ go(d.to); },
  'close-modal': function(){ closeModal(); },

  /* auth */
  'login': function(){ act(async function(){
    AU.err = '';
    await api('/api/auth/login', { body: { email: val('li-email'), password: val('li-pass') } });
    go(homeFor(C.role));
    toast('Welcome back, ' + C.me.name.split(' ')[0] + '!', 'green');
  }); },
  'logout-to-auth': function(){ ACTIONS.logout(); },
  'logout': function(){ act(async function(){
    await api('/api/auth/logout', { body: {} });
    C.me = null; C.role = null; AU = { step: 'landing', mode: null, name: '', email: AU.email, bizname: '', industry: C.industries[0] || '', role: 'client', tos: false, err: '' };
    location.hash = ''; closeModal(); render();
  }); },
  'au-step': function(d){ AU.step = d.step; AU.err = ''; render(); },
  'su-role': function(d){ AU.name = val('su-name'); AU.email = val('su-email'); AU.bizname = val('su-biz'); AU.industry = val('su-ind'); AU.role = d.role; render(); },
  'su-next': function(){ act(async function(){
    AU.name = val('su-name'); AU.email = val('su-email'); AU.bizname = val('su-biz'); AU.industry = val('su-ind');
    AU.pass = val('su-pass');
    var tos = document.getElementById('su-tos'); AU.tos = tos ? tos.checked : false;
    AU.err = '';
    if (AU.role === 'client'){
      await api('/api/auth/signup', { body: { name: AU.name, email: AU.email, password: AU.pass, role: 'client', businessName: AU.bizname, industry: AU.industry, tos: AU.tos } });
      go('#/discover'); toast('Account created — welcome!', 'green');
    } else {
      /* create account now, then run the expert wizard */
      await api('/api/auth/signup', { body: { name: AU.name, email: AU.email, password: AU.pass, role: AU.role, businessName: AU.bizname, industry: AU.industry, tos: AU.tos } });
      AU.step = 'ob1'; render();
    }
  }); },
  'ob-back': function(){
    if (AU.step === 'ob1'){
      if (AU.mode === 'upgrade'){ AU.step = 'landing'; AU.mode = null; go(homeFor(C.role)); return; }
      AU.step = 'landing'; /* account already exists; land in app as client */
      go('#/discover'); return;
    }
    if (AU.step === 'ob2'){ syncOb2(); AU.step = 'ob1'; }
    else if (AU.step === 'ob3') AU.step = 'ob2';
    render();
  },
  'ob-next': function(d){
    if (AU.step === 'ob1'){
      OB.headline = val('ob-head'); OB.years = parseInt(val('ob-years') || '0', 10) || 0;
      OB.bio = val('ob-bio'); OB.company = val('ob-company'); OB.langs = val('ob-langs') || 'English';
      if (!OB.headline.trim()){ toast('Add a headline — it is your storefront', 'red'); return; }
    }
    if (AU.step === 'ob2') syncOb2();
    AU.step = d.step; render();
  },
  'ob-price': function(d){
    syncOb2();
    if (d.mode === 'custom') OB.priceMode = 'custom';
    else { OB.priceMode = 'preset'; OB.price = parseInt(d.p, 10); }
    render();
    if (OB.priceMode === 'custom'){ var el = document.getElementById('ob-custom'); if (el) el.focus(); }
  },
  'ob-free': function(d, el){ el.classList.toggle('on'); },
  'ob-approval': function(d, el){ el.classList.toggle('on'); },
  'ob-finish': function(d){ act(async function(){
    syncOb3();
    await api('/api/seller/onboard', { body: {
      headline: OB.headline, years: OB.years, bio: OB.bio, company: OB.company, langs: OB.langs,
      industry: AU.industry || (C.clientProfiles[C.me.id] || {}).industry,
      price: OB.price, free: OB.free, sla: OB.sla, maxc: OB.maxc, approval: OB.approval,
      pan: d.kyc === '1' ? OB.pan : '', gstin: OB.gstin, upi: OB.upi
    } });
    AU.step = 'landing'; AU.mode = null;
    go('#/s/home');
    toast('You are live in Discovery 🎉', 'green');
  }); },
  'become-seller': function(){
    AU.mode = 'upgrade'; AU.step = 'ob1';
    OB = { headline: '', years: 3, bio: '', company: (C.clientProfiles[C.me.id] || {}).business_name || '', langs: 'English, Hindi', priceMode: 'preset', price: 1000, free: false, sla: 24, maxc: 4, approval: false, pan: '', gstin: '', upi: '' };
    render();
  },
  'add-client-role': function(){ act(async function(){
    await api('/api/me/client-profile', { method: 'PUT', body: { businessName: (prof(C.me.id) || {}).company || '', industry: (prof(C.me.id) || {}).industry || '', interests: '' } });
    if ((C.me.roles || []).indexOf('client') < 0) C.me.roles.push('client');
    toast('Client mode enabled — switch anytime', 'green'); render();
  }); },
  'switch-role': function(d){ act(async function(){
    await api('/api/me/role', { body: { role: d.role } });
    go(homeFor(d.role));
    toast('Switched to ' + (d.role === 'seller' ? 'expert' : 'client') + ' view');
  }); },

  /* notifications */
  'notifs': function(){ act(async function(){
    await api('/api/notifications');
    openNotifsModal();
    C.notifCount = 0; /* opening implies seen; server marks on click-through */
  }); },
  'notifs-readall': function(){ act(async function(){
    await api('/api/notifications/read-all', { body: {} });
    C.notifications.forEach(function(n){ n.read = true; });
    C.notifCount = 0; openNotifsModal(); render();
  }); },
  'notif-open': function(d){ act(async function(){
    api('/api/notifications/' + d.id + '/read', { body: {} }).catch(function(){});
    var n = C.notifications.find(function(x){ return x.id === d.id });
    if (n) n.read = true;
    closeModal();
    if (d.link) go(d.link); else render();
  }); },

  /* discover filters */
  'f-ind': function(d){ F.industry = d.v; render(); },
  'f-price': function(d){ F.price = F.price === d.v ? 'any' : d.v; render(); },
  'f-free': function(){ F.freeOnly = !F.freeOnly; render(); },
  'f-avail': function(){ F.availNow = !F.availNow; render(); },
  'chat-tab': function(d){ F.chatTab = d.v; render(); },

  /* checkout & payment */
  'checkout': function(d){ CK = { sellerId: d.id, coupon: null, codeMsg: '' }; openCheckout(d.id); },
  'ck-apply': function(){
    var code = val('ck-code').trim();
    var c = C.coupons.find(function(x){ return !x.used && x.code.toUpperCase() === code.toUpperCase() });
    if (c){ CK.coupon = c.code; CK.codeMsg = ''; }
    else { CK.coupon = null; CK.codeMsg = 'Invalid or already-used code'; }
    openCheckout(CK.sellerId);
  },
  'ck-pay': function(){ act(async function(){
    var r = await api('/api/pay/checkout', { body: { sellerId: CK.sellerId, coupon: CK.coupon } });
    if (r.mode === 'simulated'){
      modal('<div class="center" style="padding:34px 10px"><div class="spin" style="display:inline-flex;width:52px;height:52px;border-radius:26px;border:4px solid var(--brand-ghost);border-top-color:var(--brand)"></div><div class="h3" style="margin-top:18px">Simulating payment…</div><div class="tiny" style="margin-top:5px">No gateway connected — sandbox flow</div></div>');
      await new Promise(function(res){ setTimeout(res, 1100) });
      var c = await api('/api/pay/confirm-sim', { body: { orderId: r.orderId } });
      await api('/api/me');
      paySuccessModal(c.chatId, r.amount, CK.sellerId, 'simulated');
      return;
    }
    /* real Razorpay checkout */
    await loadRzpScript();
    closeModal();
    var me = C.me;
    var rz = new window.Razorpay({
      key: r.keyId,
      order_id: r.orderId,
      amount: Math.round(r.amount * 100),
      currency: 'INR',
      name: 'Busicon',
      description: '1:1 session with ' + (user(CK.sellerId) || {}).name,
      prefill: { name: me.name, email: me.email || '' },
      theme: { color: '#3B5BDB' },
      handler: function(resp){
        act(async function(){
          modal('<div class="center" style="padding:34px 10px"><div class="spin" style="display:inline-flex;width:52px;height:52px;border-radius:26px;border:4px solid var(--brand-ghost);border-top-color:var(--brand)"></div><div class="h3" style="margin-top:18px">Verifying payment…</div></div>');
          var v = await api('/api/pay/verify', { body: { orderId: resp.razorpay_order_id, paymentId: resp.razorpay_payment_id, signature: resp.razorpay_signature } });
          await api('/api/me');
          paySuccessModal(v.chatId, r.amount, CK.sellerId, 'razorpay');
        });
      },
      modal: { ondismiss: function(){ toast('Payment cancelled — nothing was charged'); } }
    });
    rz.on && rz.on('payment.failed', function(resp){ toast('Payment failed: ' + (resp.error && resp.error.description || 'try again'), 'red'); });
    rz.open();
  }); },
  'free-chat': function(d){ act(async function(){
    var r = await api('/api/pay/free', { body: { sellerId: d.id } });
    closeModal(); toast('Free session started', 'green');
    go('#/chat/' + r.chatId);
  }); },

  /* chat */
  'send': function(d){ act(async function(){
    var text = (DRAFTS[d.id] || val('composer-in') || '').trim();
    if (!text) return;
    if (detectContact(text)) toast('Heads up: sharing contact details moves you outside escrow & SLA protection', 'red');
    DRAFTS[d.id] = ''; FOCUS = 'composer-in';
    await api('/api/chats/' + d.id + '/messages', { body: { text: text } });
    render();
  }); },
  'accept-req': function(d){ act(async function(){
    await api('/api/chats/' + d.id + '/accept', { body: {} });
    toast('Request accepted — SLA clock started', 'green');
    if (C.sellerHome) await loadSellerHome().catch(function(){});
    render();
  }); },
  'decline-req': function(d){
    modal('<div class="sh-title">Decline this request?</div><p class="sub" style="margin-bottom:12px">The client\'s payment is refunded in full' + (C.settings.razorpayConnected ? ' through Razorpay' : '') + '. No SLA penalty for declining.</p>' +
      '<div class="field"><label>Reason (shared with client)</label><input class="input" id="dec-reason" placeholder="e.g. Outside my expertise"></div>' +
      '<button class="btn danger block" data-action="decline-confirm" data-id="' + d.id + '">Decline & refund</button>' +
      '<button class="btn ghost block" style="margin-top:9px" data-action="close-modal">Keep request</button>');
  },
  'decline-confirm': function(d){ act(async function(){
    await api('/api/chats/' + d.id + '/decline', { body: { reason: val('dec-reason') } });
    closeModal(); toast('Declined — client fully refunded');
    if (C.sellerHome) await loadSellerHome().catch(function(){});
    render();
  }); },
  'complete': function(d){ act(async function(){
    await api('/api/chats/' + d.id + '/complete', { body: {} });
    render();
    RV = { chatId: d.id, rating: 0, draft: '' };
    setTimeout(function(){ openReview(d.id) }, 350);
  }); },
  'dispute': function(d){
    modal('<div class="sh-title">Raise a dispute</div><p class="sub" style="margin-bottom:12px">Funds freeze in escrow while the platform reviews the full chat transcript and resolves fairly.</p>' +
      '<div class="field"><label>What went wrong?</label><textarea class="input" id="dsp-reason" placeholder="Describe the issue…"></textarea></div>' +
      '<button class="btn block" data-action="dispute-submit" data-id="' + d.id + '">Submit dispute</button>');
  },
  'dispute-submit': function(d){ act(async function(){
    await api('/api/chats/' + d.id + '/dispute', { body: { reason: val('dsp-reason') } });
    closeModal(); toast('Dispute submitted — the platform will review', 'green');
  }); },
  'report': function(d){
    modal('<div class="sh-title">Report this conversation</div>' +
      '<div class="field" style="margin-top:8px"><label>Reason</label><textarea class="input" id="rep-reason" placeholder="Spam, abuse, off-platform solicitation…"></textarea></div>' +
      '<button class="btn danger block" data-action="report-submit" data-id="' + d.id + '">Report to moderators</button>');
  },
  'report-submit': function(d){ act(async function(){
    await api('/api/chats/' + d.id + '/report', { body: { reason: val('rep-reason') } });
    closeModal(); toast('Reported — moderators will review', 'green');
  }); },

  /* reviews */
  'review': function(d){ RV = { chatId: d.id, rating: 0, draft: '' }; openReview(d.id); },
  'rv-star': function(d){ RV.draft = val('rv-text'); RV.rating = parseInt(d.n, 10); openReview(RV.chatId); },
  'rv-submit': function(){ act(async function(){
    await api('/api/chats/' + RV.chatId + '/review', { body: { rating: RV.rating, comment: val('rv-text') } });
    C.myReviewed[RV.chatId] = true;
    RV = { chatId: null, rating: 0, draft: '' };
    closeModal(); toast('Review published — thank you!', 'green'); render();
  }); },

  /* wallet */
  'invoice': function(d){ act(async function(){
    var j = await api('/api/invoices/' + d.id);
    openInvoiceModal(C.txs[d.id], j.sellerGstin);
  }); },
  'payout-modal': function(){ openPayoutModal(); },
  'po-submit': function(){ act(async function(){
    await api('/api/seller/payouts', { body: { amount: parseInt(val('po-amt'), 10), method: val('po-method') } });
    closeModal(); toast('Payout requested — pending platform approval', 'green');
    await loadWallet(); render();
  }); },
  'statement': function(){
    var d = C.sellerWallet; if (!d) return;
    var rows = d.transactions.map(function(id){ return C.txs[id] }).filter(Boolean);
    var csv = ['Date,Invoice,Client,Gross,PlatformFee25,NetEarning75,Mode,Status,GatewayRef'].concat(rows.map(function(t){
      var c = user(t.client_id);
      return [new Date(Number(t.created_at)).toISOString().slice(0, 10), t.invoice_no, c ? c.name : '', t.gross, t.fee, t.net, t.mode, t.status, t.gateway_ref].join(',');
    })).join('\n');
    var url; try { url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); } catch (e){}
    modal('<div class="sh-title">Earnings statement</div><div class="sub" style="margin-bottom:10px">' + rows.length + ' transactions · CSV</div>' +
      '<textarea class="input mono" style="height:180px;font-size:11px" readonly id="csvout">' + esc(csv) + '</textarea>' +
      '<div style="display:flex;gap:9px;margin-top:14px">' +
      (url ? '<a class="btn block" style="text-decoration:none" href="' + url + '" download="busicon-earnings.csv">' + icon('download', 17) + ' Download</a>' : '') +
      '<button class="btn ghost block" data-action="copy-csv">Copy</button></div>');
  },
  'copy-csv': function(){
    var ta = document.getElementById('csvout'); if (!ta) return;
    ta.select();
    try { document.execCommand('copy'); } catch (e){}
    if (navigator.clipboard) navigator.clipboard.writeText(ta.value).catch(function(){});
    toast('Copied to clipboard', 'green');
  },

  /* seller profile */
  'set-avail': function(d){ act(async function(){
    await api('/api/seller/availability', { method: 'PUT', body: { status: d.v } });
    if (location.hash.indexOf('#/s/home') === 0 || !location.hash) await loadSellerHome().catch(function(){});
    render(); toast('Status updated — clients see this before paying');
  }); },
  'sp-price': function(d){
    var inp = document.getElementById('sp-price'); if (inp) inp.value = d.p;
    document.querySelectorAll('.pricecard').forEach(function(el){ el.classList.remove('on') });
    var card = document.querySelector('.pricecard[data-p="' + d.p + '"]'); if (card) card.classList.add('on');
  },
  'sp-free': function(d, el){ el.classList.toggle('on'); },
  'sp-approval': function(d, el){ el.classList.toggle('on'); },
  'sp-save': function(){ act(async function(){
    await api('/api/seller/profile', { method: 'PUT', body: {
      headline: val('sp-head'), bio: val('sp-bio'), industry: val('sp-ind'),
      years: parseInt(val('sp-years'), 10), company: val('sp-company'), langs: val('sp-langs'),
      price: parseInt(val('sp-price'), 10), sla: parseInt(val('sp-sla'), 10), maxc: parseInt(val('sp-maxc'), 10),
      free: switchOn('sp-free'), approval: switchOn('sp-approval')
    } });
    render(); toast('Profile updated — changes are live immediately', 'green');
  }); },
  'sp-kyc-submit': function(){ act(async function(){
    await api('/api/seller/kyc', { body: { pan: val('sp-pan'), gstin: val('sp-gstin'), upi: val('sp-kupi') } });
    render(); toast('KYC submitted — verification usually < 24h', 'green');
  }); },
  'save-client-profile': function(){ act(async function(){
    await api('/api/me/client-profile', { method: 'PUT', body: { businessName: val('me-biz'), industry: val('me-ind'), interests: val('me-int') } });
    toast('Profile saved', 'green');
  }); },

  /* admin */
  'adm-txstatus': function(d){ C.admFilter.txStatus = d.v; render(); },
  'adm-toggle': function(d){ act(async function(){
    await api('/api/admin/users/' + d.id + '/toggle', { body: { field: d.f } });
    await loadAdmin((location.hash.match(/^#\/a\/(\w+)/) || [])[1] || 'users');
    render(); toast('Updated');
  }); },
  'adm-kyc': function(d){ act(async function(){
    await api('/api/admin/kyc/' + d.id, { body: { approve: d.ok === '1' } });
    await loadAdmin('kyc'); render();
    toast(d.ok === '1' ? 'KYC approved — payouts unlocked' : 'KYC rejected', d.ok === '1' ? 'green' : 'red');
  }); },
  'adm-payout': function(d){ act(async function(){
    await api('/api/admin/payouts/' + d.id, { body: { approve: d.ok === '1' } });
    await loadAdmin('payouts'); render();
    toast(d.ok === '1' ? 'Payout marked paid — reference generated' : 'Payout rejected');
  }); },
  'adm-dispute': function(d){ act(async function(){
    await api('/api/admin/disputes/' + d.id, { body: { outcome: d.o } });
    await loadAdmin('disputes'); render();
    toast(d.o === 'refund' ? 'Dispute resolved — client refunded' : 'Dispute resolved — funds released to expert', 'green');
  }); },
  'adm-flag': function(d){ act(async function(){
    await api('/api/admin/flags/' + d.id, { body: { action: d.o } });
    await loadAdmin('moderation'); render();
    toast(d.o === 'dismiss' ? 'Flag dismissed' : 'Content removed');
  }); },
  'set-save': function(){ act(async function(){
    await api('/api/admin/settings', { method: 'PUT', body: {
      slaAction: val('set-sla'), escrowReleaseHours: parseInt(val('set-escrow'), 10),
      autoCloseDays: parseInt(val('set-close'), 10), weeklyAutoPayout: switchOn('set-autopayout')
    } });
    await loadAdmin('settings'); render(); toast('Settings saved', 'green');
  }); },
  'set-autopayout': function(d, el){ el.classList.toggle('on'); },
  'rzp-save': function(){ act(async function(){
    var btn = document.querySelector('[data-action="rzp-save"]');
    if (btn){ btn.disabled = true; btn.textContent = 'Validating with Razorpay…'; }
    try {
      await api('/api/admin/razorpay', { body: { keyId: val('rz-key'), keySecret: val('rz-secret'), webhookSecret: val('rz-whsecret') } });
    } finally { if (btn){ btn.disabled = false; btn.textContent = 'Validate & save keys'; } }
    await api('/api/me');
    await loadAdmin('settings'); render();
    toast('Razorpay connected — real payments are now live 🎉', 'green');
  }); },
  'rzp-test': function(){ act(async function(){
    var r = await api('/api/admin/razorpay/test', { body: {} });
    toast('Connection OK — ' + r.mode.toUpperCase() + ' mode (' + r.keyId.slice(0, 14) + '…)', 'green');
  }); },
  'rzp-disconnect': function(){ act(async function(){
    await api('/api/admin/razorpay', { method: 'DELETE' });
    await api('/api/me');
    await loadAdmin('settings'); render();
    toast('Razorpay disconnected — back to simulation mode');
  }); }
};
function syncOb2(){
  if (OB.priceMode === 'custom'){ var c = parseInt(val('ob-custom') || '0', 10); if (!isNaN(c) && c >= 0) OB.price = c; }
  OB.sla = parseInt(val('ob-sla') || OB.sla, 10);
  OB.maxc = parseInt(val('ob-maxc') || OB.maxc, 10) || 4;
  OB.free = switchOn('ob-free'); OB.approval = switchOn('ob-approval');
}
function syncOb3(){
  OB.pan = val('ob-pan').toUpperCase(); OB.gstin = val('ob-gstin'); OB.upi = val('ob-upi');
}

/* ---------- events ---------- */
document.addEventListener('click', function(e){
  var el = e.target.closest('[data-action]');
  if (!el) return;
  FOCUS = null;
  var fn = ACTIONS[el.dataset.action];
  if (fn){ e.preventDefault(); fn(el.dataset, el, e); }
});
document.addEventListener('input', function(e){
  var t = e.target, di = t.dataset ? t.dataset.input : null;
  if (!di) return;
  if (di === 'disc-q'){ F.q = t.value; FOCUS = 'disc-q'; render(); }
  else if (di === 'adm-txq'){ C.admFilter.txq = t.value; FOCUS = 'adm-txq'; render(); }
  else if (di === 'adm-userq'){ C.admFilter.userq = t.value; FOCUS = 'adm-userq'; render(); }
  else if (di === 'draft'){ DRAFTS[t.dataset.id] = t.value; FOCUS = 'composer-in'; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 110) + 'px'; }
});
document.addEventListener('change', function(e){
  if (e.target.id === 'disc-sort'){ F.sort = e.target.value; render(); }
});
document.addEventListener('keydown', function(e){
  if (e.target.id === 'composer-in' && e.key === 'Enter' && !e.shiftKey){
    e.preventDefault();
    ACTIONS['send']({ id: e.target.dataset.id });
  }
  if (e.target.id === 'li-pass' && e.key === 'Enter') ACTIONS['login']();
});
window.addEventListener('hashchange', navigate);

/* countdown ticker */
setInterval(function(){
  document.querySelectorAll('[data-deadline]').forEach(function(el){
    var d = parseInt(el.getAttribute('data-deadline'), 10);
    el.textContent = left(d - now());
  });
}, 1000);

/* light global refresh: notification badge + settings drift */
setInterval(function(){
  if (!C.me || document.hidden) return;
  var prev = C.notifCount;
  api('/api/me').then(function(){ if (C.notifCount !== prev) render(); }).catch(function(){});
}, 25000);

/* ---------- boot ---------- */
(async function boot(){
  try { await api('/api/experts').then(function(j){ C.experts = (j.profiles || []).map(function(p){ return p.user_id }); }).catch(function(){}); }
  catch (e){}
  try { await api('/api/me'); } catch (e){}
  C.booted = true;
  if (C.me && !location.hash) location.hash = homeFor(C.role);
  navigate();
})();
