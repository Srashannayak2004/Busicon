/* Busicon views (part 1): shell, auth + seller onboarding, discovery,
   expert profile, checkout (Razorpay or simulated), chats, chat thread, client profile. */
'use strict';

var AU = { step: 'landing', mode: null, name: '', email: '', bizname: '', industry: '', role: 'client', tos: false, err: '' };
var OB = { headline: '', years: 3, bio: '', company: '', langs: 'English, Hindi', priceMode: 'preset', price: 1000, free: false, sla: 24, maxc: 4, approval: false, pan: '', gstin: '', upi: '' };
var RV = { chatId: null, rating: 0, draft: '' };
var CK = { sellerId: null, coupon: null, codeMsg: '' };
var AFTER = [];
var FOCUS = null;
var DRAFTS = {};

/* ---------- shell ---------- */
function navBtn(route, ic, label, active, dot){
  return '<button data-action="go" data-to="' + route + '" class="' + (active ? 'on' : '') + '" style="position:relative">' +
    (dot ? '<span class="navdot"></span>' : '') + icon(ic, 22) + '<span>' + label + '</span></button>';
}
function shell(inner, o){
  o = o || {};
  var u = sessionUser();
  var top = '';
  if (o.back){
    top = '<div class="topbar"><button class="iconbtn" data-action="go" data-to="' + o.back + '">' + icon('back', 19) + '</button>' +
      '<div class="tb-title">' + (o.title || '') + (o.sub ? '<div class="tb-sub">' + o.sub + '</div>' : '') + '</div>' +
      (o.right || '') + '</div>';
  } else {
    var nc = notifCount();
    top = '<div class="topbar">' +
      '<div class="logo"><span class="mark">b</span>' + (o.title ? '' : 'busicon') + '</div>' +
      (o.title ? '<div class="tb-title">' + o.title + '</div>' : '<div style="flex:1"></div>') +
      '<button class="iconbtn" data-action="notifs">' + icon('bell', 19) + (nc ? '<span class="dot">' + (nc > 9 ? '9+' : nc) + '</span>' : '') + '</button>' +
      (u ? '<button class="iconbtn" style="border:none;background:none" data-action="go" data-to="' + (curRole() === 'seller' ? '#/s/profile' : '#/me') + '">' + avatarHtml(u, 36) + '</button>' : '') +
      '</div>';
  }
  var nav = '';
  if (o.nav === 'client'){
    var anyUnread = Object.keys(C.unread).some(function(k){ return C.unread[k] > 0 });
    nav = '<div class="bottomnav">' +
      navBtn('#/discover', 'search', 'Explore', o.tab === 'discover') +
      navBtn('#/chats', 'chat', 'Chats', o.tab === 'chats', anyUnread) +
      navBtn('#/me', 'user', 'Profile', o.tab === 'me') + '</div>';
  } else if (o.nav === 'seller'){
    nav = '<div class="bottomnav">' +
      navBtn('#/s/home', 'home', 'Home', o.tab === 'home') +
      navBtn('#/chats', 'chat', 'Chats', o.tab === 'chats') +
      navBtn('#/s/wallet', 'wallet', 'Wallet', o.tab === 'wallet') +
      navBtn('#/s/profile', 'user', 'Profile', o.tab === 'profile') + '</div>';
  }
  return top + '<div class="content ' + (o.cls || '') + '" ' + (o.flush ? 'style="padding:0;gap:0"' : '') + '>' + inner + '</div>' + nav;
}
function spinner(label){
  return '<div style="min-height:50vh;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:12px">' +
    '<div class="spin" style="width:38px;height:38px;border-radius:19px;border:4px solid var(--brand-ghost);border-top-color:var(--brand)"></div>' +
    (label ? '<div class="tiny" style="font-weight:700">' + label + '</div>' : '') + '</div>';
}

/* ---------- AUTH ---------- */
function vAuth(){
  if (AU.step === 'signup') return vSignup();
  if (AU.step === 'ob1' || AU.step === 'ob2' || AU.step === 'ob3') return vOnboard();
  var demoHint = C.settings.demoData ?
    '<div class="card flat" style="background:var(--brand-ghost);border-color:var(--brand-soft);padding:11px 14px;margin-top:14px"><div class="tiny" style="color:var(--brand-ink);line-height:1.6"><b>Demo data is loaded.</b> Try instantly — password <b class="mono">demo1234</b>:<br>Client: <b>ananya@demo.busicon.app</b><br>Expert: <b>rajesh@demo.busicon.app</b></div></div>' : '';
  return '<div class="auth fadein">' +
    '<div class="logo" style="font-size:30px;margin-bottom:4px"><span class="mark" style="width:44px;height:44px;font-size:23px;border-radius:13px">b</span>busicon</div>' +
    '<div class="h1" style="font-size:29px;margin-top:14px">Paid business advice,<br>straight from operators.</div>' +
    '<p class="sub" style="margin-top:8px;font-size:14.5px">Chat 1:1 with business owners who have already built what you are building. They set the price, you get real answers — protected by escrow.</p>' +
    '<div style="display:flex;gap:14px;margin:16px 0 6px;font-size:12px;font-weight:600;color:var(--muted)">' +
      '<span style="display:flex;align-items:center;gap:5px">' + icon('shield', 15) + ' Escrow protected</span>' +
      '<span style="display:flex;align-items:center;gap:5px">' + icon('clock', 15) + ' Response SLA</span>' +
      '<span style="display:flex;align-items:center;gap:5px">' + icon('refresh', 15) + ' Auto-refunds</span>' +
    '</div>' +
    '<div class="field" style="margin-top:16px"><label>Email</label><input class="input" id="li-email" type="email" placeholder="you@company.com" value="' + esc(AU.email) + '"></div>' +
    '<div class="field"><label>Password</label><input class="input" id="li-pass" type="password" placeholder="••••••••"></div>' +
    (AU.err ? '<div class="tiny" style="color:var(--red);font-weight:600;margin:-6px 0 10px">' + esc(AU.err) + '</div>' : '') +
    '<button class="btn block" data-action="login">Log in</button>' +
    '<div class="center tiny" style="margin:14px 0 10px;font-weight:700;letter-spacing:.08em;color:var(--faint)">NEW HERE?</div>' +
    '<button class="btn ghost block" data-action="au-step" data-step="signup">Create an account</button>' +
    demoHint +
    (C.settings.razorpayConnected ? '' : '<p class="tiny center" style="margin-top:16px">Payments run in clearly-labeled simulation until an admin connects Razorpay in Settings.</p>') +
  '</div>';
}
function vSignup(){
  var roles = [['client','Get advice','Browse experts & book paid chats'],['seller','Give advice','Set your price, earn 75% per session'],['both','Both','One account, switch anytime']];
  var inds = C.industries.length ? C.industries : ['D2C & E-commerce','SaaS & Tech','Other'];
  return '<div class="auth fadein" style="justify-content:flex-start;padding-top:26px">' +
    '<button class="iconbtn" data-action="au-step" data-step="landing" style="margin-bottom:18px">' + icon('back', 19) + '</button>' +
    '<div class="h1">Create your account</div>' +
    '<p class="sub" style="margin:6px 0 18px">Free to join. Busicon only earns 25% when experts earn.</p>' +
    '<div class="field"><label>Your name</label><input class="input" id="su-name" value="' + esc(AU.name) + '" placeholder="e.g. Rohit Sharma"></div>' +
    '<div class="field"><label>Email</label><input class="input" id="su-email" type="email" value="' + esc(AU.email) + '" placeholder="you@company.com"></div>' +
    '<div class="field"><label>Password (8+ characters)</label><input class="input" id="su-pass" type="password"></div>' +
    '<div class="field"><label>Business / company name</label><input class="input" id="su-biz" value="' + esc(AU.bizname) + '" placeholder="e.g. Sharma Traders"></div>' +
    '<div class="field"><label>Industry</label><select class="input" id="su-ind">' + inds.map(function(i){ return '<option' + (i === AU.industry ? ' selected' : '') + '>' + i + '</option>' }).join('') + '</select></div>' +
    '<div class="field"><label>I want to…</label><div style="display:flex;flex-direction:column;gap:8px">' +
      roles.map(function(r){ return '<div class="paymeth' + (AU.role === r[0] ? ' on' : '') + '" data-action="su-role" data-role="' + r[0] + '"><span class="pm-ic">' + (r[0] === 'client' ? '🔎' : r[0] === 'seller' ? '💼' : '🔁') + '</span><span style="flex:1"><b>' + r[1] + '</b><br><span class="tiny">' + r[2] + '</span></span><span class="radio"></span></div>' }).join('') + '</div></div>' +
    '<label style="display:flex;gap:10px;align-items:flex-start;font-size:12.5px;color:var(--muted);margin:4px 0 16px;cursor:pointer"><input type="checkbox" id="su-tos" ' + (AU.tos ? 'checked' : '') + ' style="margin-top:2px;accent-color:var(--brand)"> I accept the <b>Terms of Service</b> and <b>Privacy Policy</b>. Acceptance is timestamped.</label>' +
    (AU.err ? '<div class="tiny" style="color:var(--red);font-weight:600;margin:-6px 0 10px">' + esc(AU.err) + '</div>' : '') +
    '<button class="btn block" data-action="su-next">' + (AU.role === 'client' ? 'Create account' : 'Continue — set up expert profile') + '</button>' +
  '</div>';
}
function obSteps(n){ return '<button class="iconbtn" data-action="ob-back" style="margin-bottom:16px">' + icon('back', 19) + '</button><div class="steps">' + [1,2,3].map(function(i){ return '<i class="' + (i <= n ? 'on' : '') + '"></i>' }).join('') + '</div>'; }
function vOnboard(){
  if (AU.step === 'ob1'){
    return '<div class="auth fadein" style="justify-content:flex-start;padding-top:26px">' + obSteps(1) +
      '<div class="h2">Your expert profile</div><p class="sub" style="margin:4px 0 18px">Everything is editable anytime — no approvals needed.</p>' +
      '<div class="field"><label>Headline — what can founders ask you?</label><input class="input" id="ob-head" value="' + esc(OB.headline) + '" placeholder="e.g. Built a 30-store franchise — ask me about expansion"></div>' +
      '<div class="field"><label>Years of business experience</label><input class="input" id="ob-years" type="number" min="0" max="50" value="' + OB.years + '"><div class="hint">5+ years or verified revenue = "Established" pricing tier suggestion</div></div>' +
      '<div class="field"><label>About you</label><textarea class="input" id="ob-bio" placeholder="What have you built? What questions are you best at answering?">' + esc(OB.bio) + '</textarea></div>' +
      '<div class="field"><label>Company (optional)</label><input class="input" id="ob-company" value="' + esc(OB.company) + '"></div>' +
      '<div class="field"><label>Languages</label><input class="input" id="ob-langs" value="' + esc(OB.langs) + '"></div>' +
      '<button class="btn block" data-action="ob-next" data-step="ob2">Continue</button></div>';
  }
  if (AU.step === 'ob2'){
    var established = OB.years >= 5;
    return '<div class="auth fadein" style="justify-content:flex-start;padding-top:26px">' + obSteps(2) +
      '<div class="h2">Set your price</div><p class="sub" style="margin:4px 0 6px">You keep <b>75%</b> of every paid session. Busicon takes 25% only when you earn.</p>' +
      '<p class="tiny" style="margin-bottom:14px">These tiers are suggestions based on your experience — you can charge anything, no upper limit.</p>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px">' +
        '<div class="pricecard' + (OB.priceMode === 'preset' && OB.price === 1000 ? ' on' : '') + '" data-action="ob-price" data-mode="preset" data-p="1000">' + (!established ? '<span class="sugg">SUGGESTED</span>' : '') + '<div class="pc-t">Starter</div><div class="pc-d">New / early-stage owners</div><div class="pc-p">₹1,000</div></div>' +
        '<div class="pricecard' + (OB.priceMode === 'preset' && OB.price === 2000 ? ' on' : '') + '" data-action="ob-price" data-mode="preset" data-p="2000">' + (established ? '<span class="sugg">SUGGESTED</span>' : '') + '<div class="pc-t">Established</div><div class="pc-d">5+ yrs or verified revenue</div><div class="pc-p">₹2,000</div></div>' +
        '<div class="pricecard' + (OB.priceMode === 'custom' ? ' on' : '') + '" data-action="ob-price" data-mode="custom" data-p="' + OB.price + '" style="grid-column:span 2"><div class="pc-t">Custom amount</div><div class="pc-d">Any price, your call — no ceiling</div>' +
        (OB.priceMode === 'custom' ? '<input class="input" id="ob-custom" type="number" min="0" step="100" value="' + OB.price + '" style="margin-top:8px" placeholder="e.g. 5000">' : '') + '</div>' +
      '</div>' +
      '<div class="card flat" style="padding:4px 16px;margin-bottom:12px">' +
        '<div class="togglerow"><span><span class="t">Also offer free sessions</span><div class="d">Great for building reviews & visibility first</div></span><span class="switch' + (OB.free ? ' on' : '') + '" data-action="ob-free"></span></div>' +
        '<div class="togglerow"><span><span class="t">Manually approve each request</span><div class="d">Accept / decline before chat unlocks (auto-refund on decline)</div></span><span class="switch' + (OB.approval ? ' on' : '') + '" data-action="ob-approval"></span></div>' +
      '</div>' +
      '<div class="field"><label>Response-time promise (SLA)</label><select class="input" id="ob-sla">' +
        [[2,'Within 2 hours'],[4,'Within 4 hours'],[24,'Within 24 hours'],[72,'Within 3 days']].map(function(s){ return '<option value="' + s[0] + '"' + (OB.sla === s[0] ? ' selected' : '') + '>' + s[1] + '</option>' }).join('') +
      '</select><div class="hint">Shown to clients before they pay. Miss it and the session auto-refunds — you stay in control of when, clients stay protected.</div></div>' +
      '<div class="field"><label>Max concurrent active chats</label><input class="input" id="ob-maxc" type="number" min="1" max="20" value="' + OB.maxc + '"><div class="hint">New requests pause when you are at capacity.</div></div>' +
      '<button class="btn block" data-action="ob-next" data-step="ob3">Continue</button></div>';
  }
  return '<div class="auth fadein" style="justify-content:flex-start;padding-top:26px">' + obSteps(3) +
    '<div class="h2">KYC for payouts</div><p class="sub" style="margin:4px 0 16px">Required before money can be withdrawn (RBI norms). You can start earning right away and finish this later.</p>' +
    '<div class="field"><label>PAN</label><input class="input" id="ob-pan" value="' + esc(OB.pan) + '" placeholder="ABCDE1234F" maxlength="10" style="text-transform:uppercase"></div>' +
    '<div class="field"><label>GSTIN (optional)</label><input class="input" id="ob-gstin" value="' + esc(OB.gstin) + '" placeholder="27ABCDE1234F1Z5"><div class="hint">Add it to get GST-compliant invoices on every payout</div></div>' +
    '<div class="field"><label>UPI ID for payouts</label><input class="input" id="ob-upi" value="' + esc(OB.upi) + '" placeholder="yourname@upi"></div>' +
    '<button class="btn block" data-action="ob-finish" data-kyc="1">Submit KYC & finish</button>' +
    '<button class="btn ghost block" style="margin-top:9px" data-action="ob-finish" data-kyc="0">Skip for now — finish setup</button></div>';
}

/* ---------- DISCOVER ---------- */
function availDot(p){
  var map = { available: ['#22C55E','Available now'], away: ['#F59E0B','Away'], dnd: ['#DC2626','Do not disturb'] };
  var m = map[p.availability] || map.available;
  return '<span style="display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:700;color:var(--muted)"><span style="width:7px;height:7px;border-radius:4px;background:' + m[0] + '"></span>' + m[1] + '</span>';
}
function priceTag(p){
  if (p.is_free_available && p.price > 0) return '<div class="p money">' + inr(p.price) + '</div><div class="per">or free intro</div>';
  if (p.is_free_available || p.price === 0) return '<div class="p" style="color:var(--green)">Free</div><div class="per">intro sessions</div>';
  return '<div class="p money">' + inr(p.price) + '</div><div class="per">per session</div>';
}
function expertCard(p){
  var u = user(p.user_id);
  return '<div class="xcard" data-action="go" data-to="#/expert/' + p.user_id + '">' + avatarHtml(u, 50, p.availability) +
    '<div style="flex:1;min-width:0"><div class="xname">' + esc(u.name) + verifiedBadge(p) + (p.featured ? ' <span class="pill gold">★ Featured</span>' : '') + (isNewExpert(p) ? ' <span class="pill blue">New</span>' : '') + '</div>' +
    '<div class="xhead">' + esc(p.headline) + '</div>' +
    '<div class="xmeta">' + (p.rating_count ? '<span class="star">' + iconFill('star', 12) + ' ' + Number(p.rating_avg).toFixed(1) + '</span><span>(' + p.rating_count + ')</span>' : '<span>No reviews yet</span>') +
    ' · <span>' + p.total_sessions + ' sessions</span> · <span>' + icon('clock', 11) + ' ' + slaLabel(p.sla_hours).replace('within ', '&lt; ') + '</span></div></div>' +
    '<div class="xprice">' + priceTag(p) + '<div style="margin-top:6px">' + availDot(p) + '</div></div></div>';
}
function vDiscover(){
  var list = filteredExperts();
  var featured = allExperts().filter(function(p){ return p.featured });
  var chips = ['All'].concat(C.industries);
  var priceChips = [['any','Any price'],['lt1000','Under ₹1K'],['1to2','₹1K – 2K'],['gt2','Above ₹2K']];
  var sorts = [['featured','Featured'],['rating','Top rated'],['active','Most active'],['plow','Price: low → high'],['phigh','Price: high → low'],['new','Newest experts']];
  var simNote = C.settings.razorpayConnected ? '' :
    '<div class="chatbanner amber" style="margin:0">' + icon('alert', 16) + '<span><b>Simulation mode.</b> Razorpay is not connected yet — payments are simulated so you can test everything. Admin → Settings to connect.</span></div>';
  var inner =
    '<div class="h1" style="font-size:23px">Find your next<br>unfair advantage.</div>' + simNote +
    '<div class="search">' + icon('search', 18) + '<input id="disc-q" data-input="disc-q" placeholder="Search experts, industries, problems…" value="' + esc(F.q) + '"></div>' +
    (F.q || F.industry !== 'All' || F.freeOnly || F.availNow || F.price !== 'any' || !featured.length ? '' :
      '<div class="sec-title">Featured experts <span class="tiny" style="font-weight:600">promoted</span></div>' +
      '<div class="fcarousel">' + featured.map(function(p){
        var u = user(p.user_id);
        var parts = String(u.name).split(' ');
        return '<div class="fcard" data-action="go" data-to="#/expert/' + p.user_id + '">' + avatarHtml(u, 40) +
          '<div class="fname">' + esc(parts[0]) + ' ' + esc(parts[1] ? parts[1][0] + '.' : '') + (p.verified ? ' ✓' : '') + '</div>' +
          '<div class="fhead">' + esc(p.headline) + '</div>' +
          '<div class="fbottom"><span class="fstar">★ ' + Number(p.rating_avg).toFixed(1) + '</span><span>' + (p.is_free_available && !p.price ? 'Free' : inr(p.price)) + '</span></div></div>';
      }).join('') + '</div>') +
    '<div class="chiprow">' + chips.map(function(c){ return '<button class="chip' + (F.industry === c ? ' on' : '') + '" data-action="f-ind" data-v="' + esc(c) + '">' + esc(c) + '</button>' }).join('') + '</div>' +
    '<div class="chiprow" style="padding-top:0">' +
      priceChips.map(function(c){ return '<button class="chip' + (F.price === c[0] ? ' on' : '') + '" data-action="f-price" data-v="' + c[0] + '">' + c[1] + '</button>' }).join('') +
      '<button class="chip' + (F.freeOnly ? ' on' : '') + '" data-action="f-free">Free only</button>' +
      '<button class="chip' + (F.availNow ? ' on' : '') + '" data-action="f-avail">Available now</button>' +
    '</div>' +
    '<div style="display:flex;align-items:center;justify-content:space-between"><span class="tiny" style="font-weight:700">' + list.length + ' expert' + (list.length === 1 ? '' : 's') + '</span>' +
      '<select class="input" id="disc-sort" style="width:auto;padding:7px 10px;font-size:12.5px;border-radius:9px">' + sorts.map(function(s){ return '<option value="' + s[0] + '"' + (F.sort === s[0] ? ' selected' : '') + '>' + s[1] + '</option>' }).join('') + '</select></div>' +
    (list.length ? '<div style="display:flex;flex-direction:column;gap:11px">' + list.map(expertCard).join('') + '</div>'
      : '<div class="empty"><div class="big">🔍</div><div class="t">No experts match</div><div class="d">Try clearing a filter or two.</div></div>');
  return shell(inner, { nav: 'client', tab: 'discover' });
}

/* ---------- EXPERT PROFILE ---------- */
function vExpert(id){
  var page = C.expertPage;
  if (!page || page.id !== id) return shell(spinner('Loading expert…'), { back: '#/discover', title: 'Expert', nav: 'client' });
  var p = prof(id), u = user(id);
  if (!p || !u) return shell('<div class="empty"><div class="big">🚫</div><div class="t">This expert is unavailable</div></div>', { back: '#/discover', title: 'Expert', nav: 'client' });
  var viewer = page.viewer || {};
  var cta;
  if (viewer.isSelf) cta = '<button class="btn ghost block" data-action="go" data-to="#/s/profile">This is you — edit profile</button>';
  else if (viewer.existingChatId) cta = '<button class="btn block" data-action="go" data-to="#/chat/' + viewer.existingChatId + '">Open your ongoing session</button>';
  else if (!C.me) cta = '<button class="btn block" data-action="logout-to-auth">Log in to start a session</button>';
  else if (!viewer.canBuy) cta = '<button class="btn block" disabled>' + esc(viewer.reason || 'Unavailable') + '</button>';
  else {
    cta = p.price > 0 ? '<button class="btn block" data-action="checkout" data-id="' + id + '">Pay ' + inr(p.price) + ' & Start Chat</button>'
                      : '<button class="btn block" data-action="free-chat" data-id="' + id + '">Start Free Chat</button>';
    if (p.is_free_available && p.price > 0) cta += '<button class="btn soft block" style="margin-top:9px" data-action="free-chat" data-id="' + id + '">Start free intro chat</button>';
  }
  var slaMissNote = p.sla_miss_count > 2 ? '<div class="chatbanner amber" style="margin:0">' + icon('alert', 16) + '<span>This expert has missed their response window ' + p.sla_miss_count + ' times. You are still fully protected by auto-refund.</span></div>' : '';
  var reviews = page.reviews || [];
  var inner =
    '<div class="card pad-lg center" style="position:relative">' +
      (p.featured ? '<span class="pill gold" style="position:absolute;top:14px;left:14px">★ Featured</span>' : '') +
      (isNewExpert(p) ? '<span class="pill blue" style="position:absolute;top:14px;right:14px">New on Busicon</span>' : '') +
      '<div style="display:flex;justify-content:center">' + avatarHtml(u, 76, p.availability) + '</div>' +
      '<div class="h2" style="margin-top:10px">' + esc(u.name) + ' ' + verifiedBadge(p) + '</div>' +
      '<div class="sub" style="margin-top:3px">' + esc(p.headline) + '</div>' +
      '<div class="tiny" style="margin-top:5px">' + esc(p.company || '') + '</div>' +
      '<div style="display:flex;justify-content:center;gap:8px;margin-top:11px;flex-wrap:wrap"><span class="pill gray">' + esc(p.industry) + '</span><span class="pill gray">' + p.years + ' yrs experience</span>' + (p.requires_manual_approval ? '<span class="pill amber">Reviews each request</span>' : '') + '</div>' +
    '</div>' +
    '<div class="statgrid" style="grid-template-columns:1fr 1fr 1fr">' +
      '<div class="stat"><div class="k">Rating</div><div class="v">' + (p.rating_count ? Number(p.rating_avg).toFixed(1) + '<span style="font-size:13px;color:var(--gold)"> ★</span>' : '—') + '</div><div class="s">' + p.rating_count + ' reviews</div></div>' +
      '<div class="stat"><div class="k">Sessions</div><div class="v">' + p.total_sessions + '</div><div class="s">completed</div></div>' +
      '<div class="stat"><div class="k">Responds</div><div class="v" style="font-size:16px;padding-top:4px">' + slaLabel(p.sla_hours).replace('within ', '< ') + '</div><div class="s">SLA-backed</div></div>' +
    '</div>' +
    slaMissNote +
    '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center">' +
      '<div>' + availDot(p) + '<div class="tiny" style="margin-top:3px">Status is set by the expert — you always see it before paying</div></div>' +
      '<div style="text-align:right">' + priceTag(p) + '</div></div></div>' +
    '<div class="card"><div class="h3" style="margin-bottom:7px">About</div><p style="font-size:13.5px;color:#3C4657;line-height:1.6">' + esc(p.bio) + '</p>' +
      '<div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:11px">' + (p.languages || []).map(function(l){ return '<span class="pill gray">' + esc(l) + '</span>' }).join('') + '</div></div>' +
    '<div class="card"><div class="h3" style="margin-bottom:4px">How your money is protected</div>' +
      '<div style="font-size:12.5px;color:var(--muted);line-height:1.7">' +
        '1. You pay → funds held in <b>escrow</b>, not sent to the expert.<br>' +
        '2. Expert must respond <b>' + slaLabel(p.sla_hours) + '</b> or you get an automatic full refund.<br>' +
        '3. Money releases only when the session completes (or ' + (C.settings.escrowReleaseHours || 48) + 'h after their first reply).</div></div>' +
    '<div class="card"><div class="h3" style="margin-bottom:2px">Reviews (' + p.rating_count + ')</div>' +
      (reviews.length ? reviews.map(function(r){
        var ru = user(r.reviewer_id);
        return '<div class="review"><div class="rhead">' + avatarHtml(ru, 30) + '<div><div class="rname">' + esc(ru ? ru.name : 'Client') + '</div>' + starsHtml(r.rating, 11) + '</div><span class="tiny" style="margin-left:auto">' + rel(r.created_at) + '</span></div>' +
          (r.comment ? '<div class="rtext">' + esc(r.comment) + '</div>' : '') + '</div>';
      }).join('') : '<div class="tiny" style="padding:10px 0">No public reviews yet — early sessions help new experts build trust.</div>') + '</div>' +
    '<div style="position:sticky;bottom:12px;margin-top:2px">' + cta + '</div>';
  return shell(inner, { back: curRole() === 'seller' ? '#/s/home' : '#/discover', title: esc(u.name), sub: esc(p.industry), nav: curRole() === 'seller' ? 'seller' : 'client' });
}

/* ---------- CHECKOUT ---------- */
function openCheckout(sellerId){
  var p = prof(sellerId), u = user(sellerId);
  CK.sellerId = sellerId;
  var coupons = C.coupons.filter(function(c){ return !c.used });
  var gross = p.price;
  var applied = CK.coupon ? coupons.find(function(c){ return c.code.toUpperCase() === CK.coupon.toUpperCase() }) : null;
  var discount = applied ? Math.round(gross * applied.pct / 100) : 0;
  var payable = gross - discount;
  var fee = Math.round(payable * (C.settings.feePct || 25) / 100);
  var connected = C.settings.razorpayConnected;
  modal('<div class="sh-title">Pay & unlock chat</div>' +
    '<div style="display:flex;gap:11px;align-items:center;margin:8px 0 4px">' + avatarHtml(u, 44, p.availability) +
      '<div style="flex:1"><b>' + esc(u.name) + '</b><div class="tiny">' + esc(p.industry) + ' · responds ' + slaLabel(p.sla_hours) + '</div></div>' +
      '<div class="h3 money">' + inr(gross) + '</div></div>' +
    '<div class="chatbanner blue" style="margin:10px 0">' + icon('shield', 17) + '<span><b>Escrow protected.</b> ' + esc(String(u.name).split(' ')[0]) + ' must respond ' + slaLabel(p.sla_hours) + ' or you are auto-refunded in full. Funds release only when the session completes.</span></div>' +
    (p.requires_manual_approval ? '<div class="chatbanner amber" style="margin:0 0 10px">' + icon('alert', 16) + '<span>This expert reviews each request before accepting. If declined, you are refunded instantly.</span></div>' : '') +
    '<div class="card flat" style="padding:4px 16px;margin-bottom:12px">' +
      '<div class="payline"><span class="l">Session price</span><span class="r money">' + inr(gross) + '</span></div>' +
      (discount ? '<div class="payline"><span class="l" style="color:var(--green)">Code ' + esc(applied.code) + ' (−' + applied.pct + '%)</span><span class="r money" style="color:var(--green)">− ' + inr(discount) + '</span></div>' : '') +
      '<div class="payline"><span class="l">Platform fee (already included)</span><span class="r tiny" style="align-self:center">' + (C.settings.feePct || 25) + '% of session · ' + inr(fee) + '</span></div>' +
      '<div class="payline" style="font-weight:800"><span class="l" style="color:var(--ink);font-weight:800">You pay</span><span class="r money" style="font-size:17px">' + inr(payable) + '</span></div></div>' +
    (coupons.length && !applied ?
      '<div style="display:flex;gap:8px;margin-bottom:12px"><input class="input" id="ck-code" placeholder="Have a code? e.g. ' + esc(coupons[0].code) + '" style="flex:1">' +
      '<button class="btn ghost" data-action="ck-apply" style="flex:none">Apply</button></div>' +
      (CK.codeMsg ? '<div class="tiny" style="color:var(--red);margin:-6px 0 10px">' + esc(CK.codeMsg) + '</div>' : '')
      : applied ? '<div class="tiny" style="color:var(--green);font-weight:700;margin-bottom:10px">✓ ' + esc(applied.code) + ' applied — repeat-client reward</div>' : '') +
    (connected ?
      '<div class="card flat" style="padding:12px 14px;margin-bottom:12px;display:flex;gap:10px;align-items:center">' + icon('pay', 20) + '<span class="tiny" style="line-height:1.5"><b>Secure Razorpay checkout' + (C.settings.razorpayMode === 'test' ? ' (TEST MODE)' : '') + '.</b> Choose UPI, card, netbanking or wallet in the payment window.</span></div>'
      : '<div class="chatbanner amber" style="margin:0 0 12px">' + icon('zap', 16) + '<span><b>Simulation mode.</b> Razorpay is not connected yet, so this payment will be simulated end-to-end (no money moves). Everything else — escrow, SLA, wallet — behaves exactly like production.</span></div>') +
    '<button class="btn block" data-action="ck-pay">' + (connected ? 'Pay ' + inr(payable) + ' securely' : 'Simulate payment of ' + inr(payable)) + '</button>' +
    '<div class="tiny center" style="margin-top:10px;display:flex;align-items:center;justify-content:center;gap:5px">' + icon('shield', 13) + (connected ? ' Powered by Razorpay · UPI, cards, netbanking, wallets' : ' Connect Razorpay in Admin → Settings to take real payments') + '</div>');
}
function paySuccessModal(chatId, payable, sellerId, mode){
  var p = prof(sellerId);
  modal('<div class="center" style="padding:22px 6px">' +
    '<div style="width:62px;height:62px;border-radius:31px;background:var(--green-bg);color:var(--green);display:inline-flex;align-items:center;justify-content:center">' + icon('check', 30) + '</div>' +
    '<div class="h2" style="margin-top:14px">Payment ' + (mode === 'simulated' ? 'simulated' : 'successful') + '</div>' +
    '<div class="sub" style="margin-top:6px">' + inr(payable) + ' is held safely in escrow.<br>' + esc(user(sellerId).name) + ' has been notified.</div>' +
    '<div class="card flat" style="margin-top:16px;text-align:left;padding:12px 16px">' +
      '<div class="kv"><span>Response SLA</span><b>' + slaLabel(p.sla_hours) + '</b></div>' +
      '<div class="kv"><span>If they miss it</span><b style="color:var(--green)">100% auto-refund</b></div></div>' +
    '<button class="btn block" style="margin-top:16px" data-action="go" data-to="#/chat/' + chatId + '">Open chat</button></div>');
}

/* ---------- CHATS LIST ---------- */
function chatListItem(ch, meId){
  var otherId = meId === ch.client_id ? ch.seller_id : ch.client_id;
  var other = user(otherId);
  var lastMsg = C.lastMsgs[ch.id] || msgsOf(ch.id).slice(-1)[0];
  var unread = C.unread[ch.id] || 0;
  var cd = '';
  if ((ch.status === 'awaiting_response' || ch.status === 'pending_approval') && ch.sla_deadline_at)
    cd = '<div class="tiny" style="color:var(--amber);font-weight:700;display:flex;align-items:center;gap:4px;justify-content:flex-end">' + icon('timer', 12) + '<span data-deadline="' + ch.sla_deadline_at + '">' + left(ch.sla_deadline_at - now()) + '</span></div>';
  return '<div class="rowitem" data-action="go" data-to="#/chat/' + ch.id + '">' + avatarHtml(other, 46) +
    '<div style="flex:1;min-width:0"><div class="rt">' + esc(other ? other.name : '…') + (ch.is_free ? ' <span class="pill green">Free</span>' : '') + '</div>' +
    '<div class="rs">' + (lastMsg ? (lastMsg.sender_id === meId ? 'You: ' : '') + esc(String(lastMsg.text || '').slice(0, 46)) : 'Session created') + '</div>' +
    '<div style="margin-top:4px">' + chatPill(ch) + '</div></div>' +
    '<div class="rend"><div class="tiny">' + rel(ch.last_msg_at || ch.created_at) + '</div>' + cd +
    (unread ? '<div style="margin-top:4px;display:flex;justify-content:flex-end"><span class="dot" style="position:static;background:var(--brand);border:none">' + unread + '</span></div>' : '') + '</div></div>';
}
function vChats(){
  var me = sessionUser();
  var role = curRole();
  var list = myChats().filter(function(c){ return role === 'seller' ? c.seller_id === me.id : c.client_id === me.id });
  var tabs = [['all','All'],['live','Ongoing'],['done','Past']];
  var t = F.chatTab || 'all';
  if (t === 'live') list = list.filter(function(c){ return ['pending_approval','awaiting_response','active'].indexOf(c.status) >= 0 });
  if (t === 'done') list = list.filter(function(c){ return ['pending_approval','awaiting_response','active'].indexOf(c.status) < 0 });
  var inner = '<div class="seg" style="margin-bottom:2px">' + tabs.map(function(x){ return '<button class="' + (t === x[0] ? 'on' : '') + '" data-action="chat-tab" data-v="' + x[0] + '">' + x[1] + '</button>' }).join('') + '</div>' +
    (list.length ? '<div class="card flat" style="padding:2px 14px">' + list.map(function(c){ return chatListItem(c, me.id) }).join('') + '</div>'
      : '<div class="empty"><div class="big">💬</div><div class="t">No conversations here</div><div class="d">' + (role === 'seller' ? 'Paid requests from clients will appear here.' : 'Find an expert and start your first session.') + '</div>' + (role === 'client' ? '<button class="btn sm" style="margin-top:14px" data-action="go" data-to="#/discover">Browse experts</button>' : '') + '</div>');
  return shell(inner, { nav: role === 'seller' ? 'seller' : 'client', tab: 'chats', title: 'Chats' });
}

/* ---------- CHAT THREAD ---------- */
function chatBanner(ch, meId){
  var isClient = meId === ch.client_id;
  var other = user(isClient ? ch.seller_id : ch.client_id);
  var tx = txOfChat(ch);
  var otherFirst = other ? esc(String(other.name).split(' ')[0]) : 'They';
  if (ch.status === 'pending_approval'){
    if (isClient) return '<div class="chatbanner amber">' + icon('clock', 17) + '<span><b>Waiting for ' + otherFirst + ' to accept.</b> They review each request. If they decline or do not act within <span data-deadline="' + ch.sla_deadline_at + '">' + left(ch.sla_deadline_at - now()) + '</span>, your ' + inr(ch.price) + ' is auto-refunded.</span></div>';
    return '<div class="chatbanner amber">' + icon('alert', 17) + '<span><b>Accept or decline this request.</b> ' + inr(ch.price) + ' is waiting in escrow. No action within <span data-deadline="' + ch.sla_deadline_at + '">' + left(ch.sla_deadline_at - now()) + '</span> = auto-refund to the client.</span></div>';
  }
  if (ch.status === 'awaiting_response'){
    if (isClient) return '<div class="chatbanner blue">' + icon('timer', 17) + '<span><b>' + otherFirst + ' has <span data-deadline="' + ch.sla_deadline_at + '">' + left(ch.sla_deadline_at - now()) + '</span> to respond</b> (their stated SLA' + (ch.sla_extended ? ', extended once' : '') + '). ' + (tx ? 'Your ' + inr(tx.gross) + ' stays in escrow — miss = full auto-refund.' : 'Free session — reply timing is up to them.') + '</span></div>';
    return '<div class="chatbanner amber">' + icon('timer', 17) + '<span><b>Reply within <span data-deadline="' + ch.sla_deadline_at + '">' + left(ch.sla_deadline_at - now()) + '</span></b> to meet your SLA' + (tx ? ' — otherwise ' + inr(tx.gross) + ' auto-refunds and counts as a miss' : '') + '.</span></div>';
  }
  if (ch.status === 'active'){
    if (tx && tx.status === 'held') return '<div class="chatbanner green">' + icon('shield', 17) + '<span><b>' + inr(tx.gross) + ' in escrow.</b> Releases when either side marks the session complete' + (ch.escrow_release_at ? ', or automatically in <span data-deadline="' + ch.escrow_release_at + '">' + left(ch.escrow_release_at - now()) + '</span>' : '') + '.</span></div>';
    return '<div class="chatbanner green">' + icon('check', 17) + '<span>Session active. ' + (ch.is_free ? 'Free session — no payment involved.' : 'Payment settled.') + '</span></div>';
  }
  if (ch.status === 'completed') return '<div class="chatbanner blue">' + icon('check', 17) + '<span><b>Session completed</b> ' + (ch.completed_at ? rel(ch.completed_at) : '') + (ch.completed_by === 'auto' ? ' (auto-closed after inactivity)' : '') + '. ' + (tx ? inr(tx.net) + ' released to the expert.' : '') + '</span></div>';
  if (ch.status === 'refunded') return '<div class="chatbanner red">' + icon('refresh', 17) + '<span><b>Refunded.</b> ' + esc(ch.refund_reason || 'Payment returned to client.') + '</span></div>';
  if (ch.status === 'declined') return '<div class="chatbanner red">' + icon('x', 17) + '<span><b>Request declined.</b> ' + esc(ch.decline_reason || '') + ' Full refund issued.</span></div>';
  if (ch.status === 'closed') return '<div class="chatbanner blue">' + icon('check', 17) + '<span>Conversation closed. ' + esc(ch.refund_reason || '') + '</span></div>';
  return '';
}
function msgBubble(m, meId){
  var mine = m.sender_id === meId;
  var ticks = mine ? (m.read_at ? '<span style="color:#9EF0B5"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + IC.checks + '</svg></span>' : icon('check', 12)) : '';
  var warn = m.flagged ? '<div class="mwarn">' + icon('alert', 15) + '<span><b>Looks like contact details were shared.</b> Taking this off Busicon means losing escrow protection, the response SLA, dispute support and verified reviews. Repeat clients get in-app discounts instead.</span></div>' : '';
  return '<div class="msg ' + (mine ? 'me' : 'them') + '">' + esc(m.text || '') + '<div class="mmeta">' + tHM(m.sent_at) + ' ' + ticks + '</div></div>' + warn;
}
function vChat(id){
  var ch = chatById(id);
  var me = sessionUser();
  if (!ch) return shell(spinner('Opening chat…'), { back: '#/chats', title: 'Chat' });
  var isAdminViewer = curRole() === 'admin' && me.id !== ch.client_id && me.id !== ch.seller_id;
  var isClient = me.id === ch.client_id;
  var other = user(isClient ? ch.seller_id : ch.client_id);
  var p = prof(ch.seller_id);
  var msgs = msgsOf(id);
  var days = {};
  var body = msgs.map(function(m){
    var day = new Date(Number(m.sent_at)).toDateString();
    var sep = '';
    if (!days[day]){ days[day] = 1; sep = '<div class="mday">' + dshort(m.sent_at).toUpperCase() + '</div>'; }
    return sep + msgBubble(m, me.id);
  }).join('');
  if (!msgs.length) body = '<div class="empty" style="padding-top:60px"><div class="big">👋</div><div class="t">Say hello</div><div class="d">' + (isClient ? 'Share your question with full context — numbers help.' : 'The client paid for your brain. Dive in.') + '</div></div>';

  var composer = '';
  var live = ['awaiting_response','active'].indexOf(ch.status) >= 0;
  if (isAdminViewer){
    composer = '<div class="composer"><div class="tiny" style="flex:1;text-align:center;padding:10px">Admin read-only view — full transcript visible for dispute resolution</div></div>';
  } else if (ch.status === 'pending_approval' && !isClient){
    composer = '<div class="composer" style="gap:9px"><button class="btn danger soft" style="flex:1" data-action="decline-req" data-id="' + id + '">Decline & refund</button><button class="btn green" style="flex:1" data-action="accept-req" data-id="' + id + '">Accept request</button></div>';
  } else if (ch.status === 'pending_approval'){
    composer = '<div class="composer"><div class="tiny" style="flex:1;text-align:center;padding:10px">Chat unlocks when ' + esc(other ? other.name.split(' ')[0] : 'the expert') + ' accepts — or you get an instant refund</div></div>';
  } else if (live){
    composer = '<div class="composer">' +
      '<textarea class="cin" id="composer-in" data-input="draft" data-id="' + id + '" rows="1" placeholder="Type a message…">' + esc(DRAFTS[id] || '') + '</textarea>' +
      '<button class="send" data-action="send" data-id="' + id + '">' + icon('send', 19) + '</button></div>';
  } else {
    var post = '';
    if (ch.status === 'completed' && !C.myReviewed[id]){
      post = '<button class="btn block" data-action="review" data-id="' + id + '">Rate this session</button>';
    } else if (isClient){
      post = '<button class="btn soft block" data-action="go" data-to="#/expert/' + ch.seller_id + '">Book another session</button>';
    }
    composer = post ? '<div class="composer" style="display:block">' + post + '</div>' : '';
  }
  var menu = '';
  if (!isAdminViewer && live){
    menu = '<div style="display:flex;gap:8px;padding:10px 14px 0;flex-wrap:wrap">' +
      (ch.status === 'active' ? '<button class="btn xs green" data-action="complete" data-id="' + id + '">' + icon('check', 13) + ' Mark complete</button>' : '') +
      (isClient && !ch.is_free ? '<button class="btn xs ghost" data-action="dispute" data-id="' + id + '">' + icon('scale', 13) + ' Dispute</button>' : '') +
      '<button class="btn xs ghost" data-action="report" data-id="' + id + '">' + icon('flag', 13) + ' Report</button></div>';
  }
  var sub = isClient ? esc(p ? p.industry : '') + (ch.price ? ' · ' + inr(ch.price) + ' session' : ' · free session')
                     : (ch.price ? inr(ch.price) + ' session · you earn ' + inr(Math.round(ch.price * 0.75)) : 'free session');
  var inner = '<div class="chatwrap">' + chatBanner(ch, me.id) + menu + '<div class="msgs" id="msgs">' + body + '</div>' + composer + '</div>';
  AFTER.push(function(){
    var box = document.getElementById('msgs'); if (box) box.scrollTop = box.scrollHeight;
    var se = document.scrollingElement || document.documentElement;
    se.scrollTop = se.scrollHeight;
    var ta = document.getElementById('composer-in');
    if (ta && FOCUS === 'composer-in'){ ta.focus(); ta.selectionStart = ta.selectionEnd = ta.value.length; }
  });
  return shell(inner, {
    back: isAdminViewer ? '#/a/disputes' : '#/chats',
    title: '<span style="display:inline-flex;align-items:center;gap:8px">' + avatarHtml(other, 30, isClient && p ? p.availability : null) + esc(other ? other.name : '') + '</span>',
    sub: sub + ' · ' + chatPill(ch),
    nav: null, flush: true, cls: 'tight',
    right: isAdminViewer ? '<span class="pill navy">Admin view</span>' : ''
  });
}

/* ---------- CLIENT PROFILE ---------- */
function vMe(){
  var me = sessionUser();
  var cp = C.clientProfiles[me.id] || {};
  var coupons = C.coupons.filter(function(c){ return !c.used });
  var isAlsoSeller = (me.roles || []).indexOf('seller') >= 0;
  var inds = C.industries.length ? C.industries : [cp.industry || 'Other'];
  var inner =
    '<div class="card pad-lg center">' + '<div style="display:flex;justify-content:center">' + avatarHtml(me, 70) + '</div>' +
      '<div class="h2" style="margin-top:10px">' + esc(me.name) + '</div>' +
      '<div class="sub">' + esc(cp.business_name || '') + (cp.industry ? ' · ' + esc(cp.industry) : '') + '</div>' +
      '<div class="tiny" style="margin-top:4px">' + esc(me.email || '') + (me.tos_at ? ' · ToS accepted ' + dfull(me.tos_at) : '') + '</div></div>' +
    (coupons.length ? '<div class="card" style="background:linear-gradient(135deg,#FFF8EA,#FFEFD2);border-color:#F3DFB6"><div class="h3" style="display:flex;align-items:center;gap:7px">' + icon('gift', 17) + ' Your rewards</div>' +
      coupons.map(function(c){ return '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:9px"><span><b class="mono" style="font-size:14px">' + esc(c.code) + '</b><div class="tiny">' + esc(c.note) + '</div></span><span class="pill gold">−' + c.pct + '%</span></div>' }).join('') + '</div>' : '') +
    '<div class="card"><div class="h3" style="margin-bottom:10px">Your buying profile</div>' +
      '<div class="field"><label>Business name</label><input class="input" id="me-biz" value="' + esc(cp.business_name || '') + '"></div>' +
      '<div class="field"><label>Industry</label><select class="input" id="me-ind">' + inds.map(function(i){ return '<option' + (i === cp.industry ? ' selected' : '') + '>' + i + '</option>' }).join('') + '</select></div>' +
      '<div class="field" style="margin-bottom:6px"><label>What are you looking for?</label><textarea class="input" id="me-int">' + esc(cp.interests || '') + '</textarea></div>' +
      '<button class="btn sm block" data-action="save-client-profile">Save changes</button></div>' +
    (isAlsoSeller ?
      '<button class="btn dark block" data-action="switch-role" data-role="seller">' + icon('briefcase', 17) + ' Switch to expert view</button>' :
      '<div class="card" style="background:linear-gradient(150deg,var(--navy),#27439E);color:#fff;border:none"><div class="h3">Sell your expertise</div><p style="font-size:12.5px;color:#C6D2F5;margin-top:4px;line-height:1.55">You have built something — other founders will pay to learn from it. Set your own price, keep 75%, stay in full control of when you engage.</p>' +
      '<button class="btn block" style="background:#fff;color:var(--navy);margin-top:12px" data-action="become-seller">Become an expert →</button></div>') +
    '<button class="btn ghost block" data-action="logout">' + icon('logout', 16) + ' Log out</button>';
  return shell(inner, { nav: 'client', tab: 'me', title: 'Profile' });
}

/* ---------- notifications & review & invoice modals ---------- */
function openNotifsModal(){
  var list = C.notifications;
  var icmap = { pay:'pay', msg:'msg', chat:'chat', star:'star', alert:'alert', gift:'gift', clock:'clock', check:'check', idcard:'idcard', bank:'bank', scale:'scale', sparkle:'sparkle' };
  modal('<div style="display:flex;align-items:center;justify-content:space-between"><div class="sh-title">Notifications</div>' +
    (list.some(function(n){ return !n.read }) ? '<button class="btn xs soft" data-action="notifs-readall">Mark all read</button>' : '') + '</div>' +
    (list.length ? '<div>' + list.map(function(n){
      return '<div class="notif' + (n.read ? '' : ' unread') + '" data-action="notif-open" data-id="' + n.id + '" data-link="' + esc(n.link || '') + '">' +
        '<span class="nic">' + icon(icmap[n.icon] || 'bell', 18) + '</span>' +
        '<span style="flex:1;min-width:0"><div class="nt">' + esc(n.title) + '</div><div class="nb">' + esc(n.body) + '</div><div class="ntime">' + rel(n.created_at) + '</div></span>' +
        (!n.read ? '<span class="udot"></span>' : '') + '</div>';
    }).join('') + '</div>'
    : '<div class="empty"><div class="big">🔔</div><div class="t">Nothing yet</div><div class="d">Payment, chat and payout updates land here.</div></div>'));
}
function openReview(chatId){
  var ch = chatById(chatId); if (!ch) return;
  var me = sessionUser();
  var other = user(me.id === ch.client_id ? ch.seller_id : ch.client_id);
  RV.chatId = chatId;
  modal('<div class="sh-title center">Rate your session</div>' +
    '<div class="center" style="margin-top:10px">' + avatarHtml(other, 56) + '<div class="h3" style="margin-top:8px">' + esc(other.name) + '</div><div class="tiny">Reviews are public and help the whole community</div></div>' +
    '<div class="bigstars">' + [1,2,3,4,5].map(function(i){ return '<button class="' + (i <= RV.rating ? 'on' : '') + '" data-action="rv-star" data-n="' + i + '">★</button>' }).join('') + '</div>' +
    '<textarea class="input" id="rv-text" placeholder="What was most useful? (optional)">' + esc(RV.draft || '') + '</textarea>' +
    '<button class="btn block" style="margin-top:14px" data-action="rv-submit" ' + (RV.rating ? '' : 'disabled') + '>Submit review</button>' +
    '<button class="btn ghost block" style="margin-top:9px" data-action="close-modal">Maybe later</button>');
}
function openInvoiceModal(t, sellerGstin){
  var seller = user(t.seller_id), client = user(t.client_id);
  var feeBase = Math.round(t.fee / 1.18), gst = t.fee - feeBase;
  modal('<div style="display:flex;justify-content:space-between;align-items:flex-start">' +
      '<div><div class="logo" style="font-size:17px"><span class="mark" style="width:26px;height:26px;font-size:13px">b</span>busicon</div><div class="tiny" style="margin-top:4px">Auto-generated per transaction</div></div>' +
      '<div style="text-align:right"><div class="h3">' + esc(t.invoice_no || t.id) + '</div><div class="tiny">' + dfull(t.created_at) + '</div>' + txPill(t) + '</div></div>' +
    '<div class="divider" style="margin:14px 0"></div>' +
    '<div style="display:flex;justify-content:space-between;gap:12px;font-size:12.5px">' +
      '<div><div class="tiny" style="font-weight:700;letter-spacing:.05em">EXPERT (PAYEE)</div><b>' + esc(seller ? seller.name : '') + '</b>' + (sellerGstin ? '<div class="tiny">GSTIN ' + esc(sellerGstin) + '</div>' : '<div class="tiny">GSTIN not provided</div>') + '</div>' +
      '<div style="text-align:right"><div class="tiny" style="font-weight:700;letter-spacing:.05em">CLIENT (PAYER)</div><b>' + esc(client ? client.name : '') + '</b><div class="tiny">' + (t.mode === 'razorpay' ? 'via Razorpay · ' : 'simulated · ') + esc(t.gateway_ref || '') + '</div></div></div>' +
    '<div class="card flat" style="margin-top:14px;padding:6px 16px">' +
      '<div class="payline"><span class="l">1:1 consultation session' + (t.coupon ? ' (repeat-client code applied)' : '') + '</span><span class="r money">' + inr(t.gross) + '</span></div>' +
      '<div class="payline"><span class="l">Platform commission (25%)</span><span class="r money">− ' + inr(feeBase) + '</span></div>' +
      '<div class="payline"><span class="l">GST @18% on commission</span><span class="r money">− ' + inr(gst) + '</span></div>' +
      '<div class="payline" style="font-weight:800"><span class="l" style="color:var(--ink);font-weight:800">Net payable to expert (75%)</span><span class="r money" style="font-size:16px">' + inr(t.net) + '</span></div>' +
    '</div>' +
    '<p class="tiny" style="margin-top:12px">Funds ' + (t.status === 'held' ? 'are held in escrow until the session completes.' : t.status === 'released' ? 'released to expert wallet on ' + dfull(t.released_at || t.created_at) + '.' : 'were refunded to the client' + (t.refund_reason ? ' — ' + esc(t.refund_reason) : '') + '.') + '</p>' +
    '<button class="btn ghost block" style="margin-top:12px" data-action="close-modal">Close</button>');
}
