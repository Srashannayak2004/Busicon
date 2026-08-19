/* Busicon SPA core — API client, entity cache, shared helpers.
   The cache C mirrors server rows (snake_case) so views read them directly. */
'use strict';

var HOUR = 3600e3, DAY = 24 * HOUR;
function now(){ return Date.now(); }

/* ================= cache ================= */
var C = {
  booted: false,
  me: null, role: null, notifCount: 0,
  settings: { feePct: 25, razorpayConnected: false, razorpayMode: null },
  users: {}, profiles: {}, clientProfiles: {}, kyc: {},
  coupons: [],
  industries: [],
  experts: [],            // list of user_ids with profiles (discovery)
  chats: {}, chatList: [], lastMsgs: {}, unread: {},
  msgs: {},               // chatId -> [messages]
  txs: {},
  notifications: [],
  expertPage: null,       // { id, reviews, viewer, capacity }
  sellerHome: null, sellerWallet: null,
  admin: {},              // per-tab payloads
  invoice: null,
  loading: false, loadError: null
};

function merge(j){
  if (!j || typeof j !== 'object') return j;
  if (j.me !== undefined){ C.me = j.me; }
  if (j.role) C.role = j.role;
  if (j.settings) C.settings = Object.assign({}, C.settings, j.settings);
  if (typeof j.notifCount === 'number') C.notifCount = j.notifCount;
  (j.users || []).forEach(function(u){ C.users[u.id] = Object.assign(C.users[u.id] || {}, u); });
  (j.profiles || []).forEach(function(p){ C.profiles[p.user_id] = p; });
  (j.clientProfiles || []).forEach(function(p){ C.clientProfiles[p.user_id] = p; });
  (j.kyc || []).forEach(function(k){ C.kyc[k.user_id] = k; });
  if (j.coupons) C.coupons = j.coupons;
  if (j.industries) C.industries = j.industries;
  (j.chats || []).forEach(function(ch){
    C.chats[ch.id] = ch;
    if (C.chatList.indexOf(ch.id) < 0) C.chatList.push(ch.id);
  });
  (j.transactions || []).forEach(function(t){ C.txs[t.id] = t; });
  (j.messages || []).forEach(function(m){
    var arr = C.msgs[m.chat_id] = C.msgs[m.chat_id] || [];
    if (!arr.some(function(x){ return x.id === m.id })) arr.push(m);
    arr.sort(function(a, b){ return a.sent_at - b.sent_at });
  });
  if (j.lastMsgs) C.lastMsgs = Object.assign(C.lastMsgs, j.lastMsgs);
  if (j.unread) C.unread = Object.assign(C.unread, j.unread);
  if (j.notifications) C.notifications = j.notifications;
  return j;
}

/* ================= API ================= */
async function api(path, opts){
  opts = opts || {};
  var res = await fetch(path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin'
  });
  var json = null;
  try { json = await res.json(); } catch (e){ json = {}; }
  if (!res.ok || json.error){
    var err = new Error(json.error || ('Request failed (' + res.status + ')'));
    err.status = res.status; err.data = json;
    throw err;
  }
  return merge(json);
}

/* ================= lookups (same names as ever) ================= */
function user(id){ return C.users[id]; }
function prof(id){ return C.profiles[id]; }
function sessionUser(){ return C.me; }
function curRole(){ return C.role; }
function chatById(id){ return C.chats[id]; }
function txOfChat(ch){ return ch && ch.tx_id ? C.txs[ch.tx_id] : null; }
function msgsOf(chatId){ return C.msgs[chatId] || []; }
function myChats(){
  return C.chatList.map(function(id){ return C.chats[id] }).filter(Boolean)
    .sort(function(a, b){ return (b.last_msg_at || b.created_at) - (a.last_msg_at || a.created_at) });
}
function notifCount(){ return C.notifCount; }

/* ================= formatting ================= */
function inr(n){ return '₹' + Math.round(n).toLocaleString('en-IN'); }
function esc(s){ return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function dshort(ts){ return new Date(Number(ts)).toLocaleDateString('en-IN', { day:'numeric', month:'short' }); }
function dfull(ts){ return new Date(Number(ts)).toLocaleDateString('en-IN', { day:'numeric', month:'short', year:'numeric' }); }
function tHM(ts){ return new Date(Number(ts)).toLocaleTimeString('en-IN', { hour:'numeric', minute:'2-digit', hour12:true }).toUpperCase(); }
function rel(ts){
  var s = Math.max(0, now() - ts);
  if (s < 60e3) return 'just now';
  if (s < HOUR) return Math.floor(s/60e3) + 'm ago';
  if (s < DAY) return Math.floor(s/HOUR) + 'h ago';
  if (s < 7*DAY) return Math.floor(s/DAY) + 'd ago';
  return dshort(ts);
}
function left(ms){
  if (ms <= 0) return 'now';
  var h = Math.floor(ms/HOUR), m = Math.floor((ms%HOUR)/60e3);
  if (h >= 48) return Math.floor(h/24) + 'd ' + (h%24) + 'h';
  if (h > 0) return h + 'h ' + m + 'm';
  var sec = Math.floor((ms%60e3)/1000);
  return m + 'm ' + sec + 's';
}
function slaLabel(h){ return h <= 2 ? 'within 2 hours' : h <= 4 ? 'within 4 hours' : h <= 24 ? 'within 24 hours' : 'within ' + Math.round(h/24) + ' days'; }

/* ================= icons (unchanged set) ================= */
var IC = {
  search:'<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  home:'<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M9 22V12h6v10"/>',
  chat:'<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  user:'<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  wallet:'<path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/>',
  bell:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  star:'<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  shield:'<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  clock:'<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  zap:'<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  chart:'<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M7 13v4"/><path d="M11 9v8"/><path d="M15 5v12"/><path d="M19 11v6"/>',
  users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  idcard:'<rect width="20" height="14" x="2" y="5" rx="2"/><circle cx="8" cy="11" r="2"/><path d="M6 15.5c.5-1 1.5-1.5 2-1.5s1.5.5 2 1.5"/><path d="M14 9h4"/><path d="M14 13h4"/>',
  bank:'<path d="M3 21h18"/><path d="M5 21V10"/><path d="M19 21V10"/><path d="M12 3 2 8h20Z"/><path d="M9 21v-6h6v6"/>',
  alert:'<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  flag:'<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="M12 1v3M12 20v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M1 12h3M20 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  logout:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
  back:'<path d="m15 18-6-6 6-6"/>',
  send:'<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  clip:'<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  check:'<polyline points="20 6 9 17 4 12"/>',
  checks:'<path d="M2 12l4.2 4.2L11 11"/><path d="M9.5 15.5 13 19l9-11"/>',
  x:'<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  download:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  eye:'<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  timer:'<line x1="10" x2="14" y1="2" y2="2"/><line x1="12" x2="15" y1="14" y2="11"/><circle cx="12" cy="14" r="8"/>',
  gift:'<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>',
  file:'<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  msg:'<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  pay:'<rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/>',
  briefcase:'<path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/>',
  sparkle:'<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  scale:'<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/>',
  refresh:'<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  ext:'<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'
};
function icon(name, size){
  size = size || 20;
  return '<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + (IC[name] || IC.sparkle) + '</svg>';
}
function iconFill(name, size){
  size = size || 14;
  return '<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="currentColor" stroke="none">' + (IC[name] || '') + '</svg>';
}
function avatarHtml(u, size, presence){
  if (!u) return '';
  size = size || 40;
  var initials = String(u.name || '?').split(' ').map(function(w){ return w[0] }).slice(0, 2).join('');
  var p = presence ? '<span class="presence ' + presence + '"></span>' : '';
  return '<span class="av" style="width:'+size+'px;height:'+size+'px;font-size:'+Math.round(size*0.38)+'px;background:linear-gradient(135deg,hsl('+(u.hue||220)+',62%,48%),hsl('+((u.hue||220)+30)+',60%,38%))">' + esc(initials) + p + '</span>';
}
function starsHtml(rating, size){
  size = size || 13;
  var out = '<span class="stars">';
  for (var i = 1; i <= 5; i++) out += '<span class="' + (i <= Math.round(rating) ? '' : 'off') + '">' + iconFill('star', size) + '</span>';
  return out + '</span>';
}
function chatPill(ch){
  var map = { pending_approval:['amber','Pending approval'], awaiting_response:['blue','Awaiting response'], active:['green','Active'], completed:['gray','Completed'], refunded:['red','Refunded'], declined:['red','Declined'], closed:['gray','Closed'] };
  var m = map[ch.status] || ['gray', ch.status];
  return '<span class="pill ' + m[0] + '">' + m[1] + '</span>';
}
function txPill(t){
  var map = { held:['amber','In escrow'], released:['green','Released'], refunded:['red','Refunded'] };
  var m = map[t.status] || ['gray', t.status];
  return '<span class="pill ' + m[0] + '">' + m[1] + '</span>';
}
function verifiedBadge(p){
  return p && p.verified ? '<span class="badge-v" title="Verified expert"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + IC.shield + '</svg></span>' : '';
}
function detectContact(text){
  var t = String(text || '');
  if (/(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/.test(t.replace(/[.,]/g,' '))) return true;
  if (/\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b/i.test(t)) return true;
  if (/(wa\.me|whatsapp|t\.me|telegram|call me|insta(gram)?\s|@[a-z0-9_]{3,})/i.test(t)) return true;
  return false;
}

/* ================= toast & modal ================= */
function toast(msg, kind){
  var root = document.getElementById('toast-root');
  var el = document.createElement('div');
  el.className = 'toast' + (kind ? ' ' + kind : '');
  el.innerHTML = (kind === 'green' ? icon('check', 16) : kind === 'red' ? icon('alert', 16) : icon('sparkle', 16)) + '<span>' + msg + '</span>';
  root.appendChild(el);
  setTimeout(function(){ el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(function(){ el.remove() }, 320); }, 3200);
}
function modal(html, wide){
  var root = document.getElementById('modal-root');
  root.innerHTML = '<div class="overlay" data-action="close-modal"></div><div class="sheet' + (wide ? ' wide' : '') + '"><div class="grab"></div>' + html + '</div>';
  root.classList.add('show');
}
function closeModal(){
  var root = document.getElementById('modal-root');
  root.classList.remove('show'); root.innerHTML = '';
}

/* ================= discovery filters (client-side, like the demo) ================= */
var F = { q: '', industry: 'All', price: 'any', freeOnly: false, availNow: false, sort: 'featured', chatTab: 'all' };
function allExperts(){
  return C.experts.map(function(id){ return C.profiles[id] }).filter(function(p){
    if (!p) return false;
    var u = user(p.user_id);
    return u && u.status === 'active';
  });
}
function isNewExpert(p){ return p.rating_count === 0 || (now() - p.joined_at) < 14 * DAY; }
function filteredExperts(){
  var list = allExperts();
  var q = F.q.trim().toLowerCase();
  if (q) list = list.filter(function(p){
    var u = user(p.user_id);
    return ((u ? u.name : '') + ' ' + p.headline + ' ' + p.industry + ' ' + p.bio + ' ' + (p.company||'')).toLowerCase().indexOf(q) >= 0;
  });
  if (F.industry !== 'All') list = list.filter(function(p){ return p.industry === F.industry });
  if (F.freeOnly) list = list.filter(function(p){ return p.is_free_available });
  if (F.availNow) list = list.filter(function(p){ return p.availability === 'available' });
  if (F.price === 'lt1000') list = list.filter(function(p){ return p.price < 1000 || p.is_free_available });
  if (F.price === '1to2') list = list.filter(function(p){ return p.price >= 1000 && p.price <= 2000 });
  if (F.price === 'gt2') list = list.filter(function(p){ return p.price > 2000 });
  list.sort(function(a, b){
    if (a.downranked !== b.downranked) return a.downranked ? 1 : -1;
    if (F.sort === 'featured'){
      if (a.featured !== b.featured) return a.featured ? -1 : 1;
      return b.rating_avg - a.rating_avg;
    }
    if (F.sort === 'rating') return b.rating_avg - a.rating_avg;
    if (F.sort === 'plow') return a.price - b.price;
    if (F.sort === 'phigh') return b.price - a.price;
    if (F.sort === 'active') return b.total_sessions - a.total_sessions;
    if (F.sort === 'new') return b.joined_at - a.joined_at;
    return 0;
  });
  return list;
}

/* ================= Chatbot Widget State & Engine ================= */
var BOT = {
  isOpen: false,
  isSending: false,
  messages: [
    {
      role: 'bot',
      text: 'Hello! I am the Busicon Assistant. Ask me to find experts by industry, check platform SLA/escrow policies, or get session advice.',
      suggestions: ['Find SaaS experts', 'How does escrow work?', 'What are the platform fees?']
    }
  ]
};

function toggleBotWindow(){
  BOT.isOpen = !BOT.isOpen;
  renderBotWidget();
}

function resetBotChat(){
  BOT.messages = [
    {
      role: 'bot',
      text: 'Chat reset. How else can I assist you on Busicon?',
      suggestions: ['Find D2C experts', 'How do SLA auto-refunds work?', 'Draft my question']
    }
  ];
  renderBotWidget();
}

async function sendBotMessage(text){
  text = (text || '').trim();
  if (!text || BOT.isSending) return;

  BOT.messages.push({ role: 'user', text: text });
  BOT.isSending = true;
  renderBotWidget();

  try {
    var res = await api('/api/chatbot/query', {
      method: 'POST',
      body: { message: text, history: BOT.messages.slice(-6) }
    });
    BOT.isSending = false;
    if (res && res.text){
      BOT.messages.push({
        role: 'bot',
        text: res.text,
        cards: res.cards || [],
        suggestions: res.suggestions || []
      });
    } else {
      BOT.messages.push({
        role: 'bot',
        text: 'Sorry, I ran into an error processing your query. Please try again.',
        suggestions: ['How does escrow work?', 'Find an expert']
      });
    }
  } catch (e){
    BOT.isSending = false;
    BOT.messages.push({
      role: 'bot',
      text: 'Connection error. Please check your internet connection.',
      suggestions: ['Try again']
    });
  }
  renderBotWidget();
}

function formatBotText(str){
  if (!str) return '';
  var s = esc(str);
  s = s.replace(/\*\*(.*?)\*\*/g, '<b>$1</b>');
  s = s.replace(/\*(.*?)\*/g, '<i>$1</i>');
  s = s.replace(/\n/g, '<br>');
  return s;
}

function renderBotWidget(){
  var root = document.getElementById('bot-root');
  if (!root){
    root = document.createElement('div');
    root.id = 'bot-root';
    document.body.appendChild(root);
  }

  var html = '';

  // Floating Action Button
  html += '<button class="bot-fab" onclick="toggleBotWindow()" aria-label="Toggle AI Assistant">';
  html += '<span>✨ Assistant</span><span class="bot-badge">AI</span>';
  html += '</button>';

  // Chat Window Drawer
  if (BOT.isOpen){
    html += '<div class="bot-window">';
    html += '  <div class="bot-header">';
    html += '    <div class="bot-title"><span class="bot-status"></span>Busicon Assistant</div>';
    html += '    <div class="bot-actions">';
    html += '      <button class="bot-btn" onclick="resetBotChat()" title="Reset Chat">↺</button>';
    html += '      <button class="bot-btn" onclick="toggleBotWindow()" title="Close">✕</button>';
    html += '    </div>';
    html += '  </div>';

    html += '  <div class="bot-messages" id="bot-msg-container">';
    BOT.messages.forEach(function(m){
      var isBot = m.role === 'bot';
      html += '<div class="bot-msg ' + (isBot ? 'bot-msg-bot' : 'bot-msg-user') + '">';
      html += formatBotText(m.text);

      if (m.cards && m.cards.length > 0){
        m.cards.forEach(function(c){
          html += '<div class="bot-expert-card">';
          html += '  <div class="bot-expert-info">';
          html += '    <div class="bot-expert-name">' + esc(c.name) + (c.verified ? ' ✓' : '') + '</div>';
          html += '    <div class="bot-expert-sub">' + esc(c.industry || 'Expert') + '</div>';
          html += '    <div class="bot-expert-price">' + (c.isFree ? 'FREE' : '₹' + Number(c.price).toLocaleString('en-IN')) + '</div>';
          html += '  </div>';
          html += '  <button class="btn primary sm" onclick="go(\'#/expert/' + c.userId + '\')">Book</button>';
          html += '</div>';
        });
      }

      if (m.suggestions && m.suggestions.length > 0){
        html += '<div class="bot-chips">';
        m.suggestions.forEach(function(sug){
          html += '<span class="bot-chip" onclick="sendBotMessage(\'' + esc(sug).replace(/'/g, "\\'") + '\')">' + esc(sug) + '</span>';
        });
        html += '</div>';
      }

      html += '</div>';
    });

    if (BOT.isSending){
      html += '<div class="bot-msg bot-msg-bot"><i>Assistant is thinking…</i></div>';
    }

    html += '  </div>';

    html += '  <form class="bot-input-area" onsubmit="event.preventDefault(); var inp=this.querySelector(\'input\'); sendBotMessage(inp.value); inp.value=\'\';">';
    html += '    <input type="text" placeholder="Ask a question or search experts…" ' + (BOT.isSending ? 'disabled' : '') + ' autofocus />';
    html += '    <button type="submit" class="bot-send-btn" ' + (BOT.isSending ? 'disabled' : '') + '>➔</button>';
    html += '  </form>';

    html += '</div>';
  }

  root.innerHTML = html;

  if (BOT.isOpen){
    var container = document.getElementById('bot-msg-container');
    if (container) container.scrollTop = container.scrollHeight;
  }
}

