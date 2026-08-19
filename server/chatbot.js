/* Busicon Chatbot Engine.
   Provides a built-in zero-dependency Knowledge Base (KB) & Expert Matcher engine,
   with a plug-and-play LLM Provider Adapter interface for future LLM integration. */
'use strict';
const { q, one } = require('./db');
const L = require('./logic');

/* ---------------- FAQ KNOWLEDGE BASE ---------------- */
const KB_FAQ = [
  {
    keywords: ['how does this work', 'how does it work', 'how busicon works', 'what is busicon', 'overview', 'about busicon', 'platform overview', 'explain'],
    title: 'Welcome to Busicon!',
    text: 'Busicon is a paid 1:1 business-advice marketplace connecting business founders and operators directly with experienced experts.\n\nKey features:\n• **Escrow Protected**: Your payment is held safely until the session completes.\n• **SLA Auto-Refund**: Experts must respond within their stated deadline or you get an automatic 100% refund.\n• **Fair Split**: Platform takes 25%, experts keep 75%.',
    suggestions: ['Find an expert in SaaS', 'How does escrow work?', 'What are the platform fees?']
  },
  {
    keywords: ['escrow', 'hold', 'money', 'safety', 'protected', 'payment hold', 'security'],
    title: 'How Escrow Protection Works',
    text: 'When you book a session on Busicon, your payment is safely held in escrow. Funds are only released to the expert once the session is completed or 48 hours after the expert\'s first response. If the expert fails to respond within their stated SLA deadline, your money is automatically 100% refunded to your payment account!',
    suggestions: ['What is the SLA policy?', 'How do refunds work?', 'Find an expert']
  },
  {
    keywords: ['sla', 'deadline', 'response time', 'auto refund', 'missed', 'late', 'timeout', 'refund policy'],
    title: 'Service Level Agreement (SLA) & Refunds',
    text: 'Every expert sets their own response SLA (e.g. 24 hours). The server runs a continuous 60-second automated sweep. If an expert does not send their first message before the SLA deadline expires, the system automatically cancels the session and triggers a full refund via Razorpay.',
    suggestions: ['How does escrow work?', 'What are the platform fees?', 'Find an expert']
  },
  {
    keywords: ['fee', 'commission', 'percentage', 'cut', '25', '75', 'pricing', 'charge', 'platform fee', 'cost'],
    title: 'Platform Fee Structure (25% / 75%)',
    text: 'Busicon operates on a transparent model: the platform retains a 25% fee on each completed session, and the expert keeps 75% of their set price. Sellers set their own pricing (free, preset, or custom).',
    suggestions: ['How do payouts work?', 'How do experts set prices?', 'Browse experts']
  },
  {
    keywords: ['razorpay', 'pay', 'checkout', 'upi', 'card', 'payment gateway', 'mode', 'simulation', 'payment methods'],
    title: 'Razorpay Payments',
    text: 'Busicon processes payments securely via Razorpay (supporting UPI, Credit/Debit cards, Netbanking, and Wallets). Admin can connect live or test keys via Admin -> Settings. If keys are not connected, the platform operates in a seamless simulation mode for testing.',
    suggestions: ['How does escrow work?', 'What is SLA protection?']
  },
  {
    keywords: ['kyc', 'pan', 'gst', 'gstin', 'bank', 'verification', 'verify seller', 'payout requirement'],
    title: 'KYC & Expert Verification',
    text: 'To request earnings payouts, experts must complete KYC verification (PAN card, optional GSTIN, and UPI ID). Admins review KYC submissions in the Admin Panel to gate safe bank/UPI transfers.',
    suggestions: ['How do payouts work?', 'How to set up expert profile?']
  },
  {
    keywords: ['payout', 'withdraw', 'earnings', 'transfer', 'money out', 'bank transfer'],
    title: 'Expert Payouts',
    text: 'Once escrow releases funds into an expert\'s net earnings balance, experts with verified KYC can submit a payout request. Admins process approved payout requests directly to the seller\'s registered UPI or bank account.',
    suggestions: ['What is KYC requirement?', 'What are platform fees?']
  },
  {
    keywords: ['dispute', 'problem', 'scam', 'bad answer', 'report', 'issue', 'complaint'],
    title: 'Dispute Resolution',
    text: 'If there is an issue during a session, either party can raise a dispute before escrow releases. Platform administrators review the dispute details and chat logs to issue a resolution (either refunding the client or releasing funds to the seller).',
    suggestions: ['How does escrow work?', 'How do I contact support?']
  },
  {
    keywords: ['prep', 'prepare', 'question', 'ask', 'draft', 'advice', 'how to ask', 'structuring'],
    title: 'Drafting Your Session Question',
    text: 'To get the highest value from a 1:1 expert session:\n1. State your business context (industry, current stage, revenues/metrics).\n2. Specify your exact bottleneck or decision.\n3. Include 2-3 specific questions you want answered.',
    suggestions: ['Find an expert', 'How does SLA work?']
  }
];

const INDUSTRIES = [
  'D2C & E-commerce', 'SaaS & Tech', 'Export / Import', 'Food & Beverage',
  'Manufacturing', 'Retail', 'Digital Marketing', 'Finance & Fundraising',
  'Logistics & Supply Chain', 'EdTech', 'Fashion & Apparel', 'Agritech'
];

/* ---------------- EXPERT SEARCH MATCH ENGINE ---------------- */
async function findExperts(queryStr) {
  const norm = queryStr.toLowerCase();
  
  let maxPrice = null;
  const priceMatch = norm.match(/(?:under|below|less than|<|\u20B9|\b)[\s]*(\d+)/i);
  if (priceMatch) {
    maxPrice = parseInt(priceMatch[1], 10);
  }
  const isFreeReq = /\bfree\b/i.test(norm);

  let matchedIndustry = null;
  for (const ind of INDUSTRIES) {
    const parts = ind.toLowerCase().split(/[\s&/]+/);
    if (parts.some(p => p.length > 2 && norm.includes(p))) {
      matchedIndustry = ind;
      break;
    }
  }

  const keywords = norm.split(/\s+/).filter(w => w.length > 2 && !['find', 'search', 'expert', 'experts', 'show', 'under', 'below', 'need', 'help', 'with', 'looking', 'for', 'advice', 'how', 'does', 'this', 'work'].includes(w));

  const allProfiles = await q(`
    SELECT bp.*, u.name, u.hue, u.roles
    FROM business_profiles bp
    JOIN users u ON u.id = bp.user_id
    WHERE u.status = 'active'
    ORDER BY bp.featured DESC, bp.rating_avg DESC, bp.total_sessions DESC
  `);

  let scored = allProfiles.map(p => {
    let score = 0;
    const headlineLower = (p.headline || '').toLowerCase();
    const bioLower = (p.bio || '').toLowerCase();
    const indLower = (p.industry || '').toLowerCase();
    const nameLower = (p.name || '').toLowerCase();

    if (matchedIndustry && (p.industry === matchedIndustry || indLower.includes(matchedIndustry.toLowerCase()))) {
      score += 10;
    }
    if (isFreeReq && p.is_free_available) score += 8;
    if (maxPrice !== null && p.price <= maxPrice) score += 5;

    for (const kw of keywords) {
      if (headlineLower.includes(kw)) score += 4;
      if (bioLower.includes(kw)) score += 2;
      if (indLower.includes(kw)) score += 4;
      if (nameLower.includes(kw)) score += 5;
    }

    if (p.featured) score += 2;
    if (p.verified) score += 1;

    return { profile: p, score };
  });

  if (keywords.length > 0 || matchedIndustry || maxPrice !== null || isFreeReq) {
    scored = scored.filter(s => s.score > 0);
  }

  scored.sort((a, b) => b.score - a.score);

  const top = scored.slice(0, 3).map(s => {
    const p = s.profile;
    return {
      userId: p.user_id,
      name: p.name,
      hue: p.hue,
      headline: p.headline,
      industry: p.industry,
      price: p.price,
      isFree: !!p.is_free_available,
      ratingAvg: p.rating_avg,
      ratingCount: p.rating_count,
      verified: !!p.verified,
      slaHours: p.sla_hours
    };
  });

  return top;
}

/* ---------------- MAIN PROCESS QUERY FUNCTION ---------------- */
async function processQuery({ user, message, history = [] }) {
  const msg = String(message || '').trim();
  if (!msg) {
    return {
      text: 'Hello! I am the Busicon Assistant. How can I help you today?',
      suggestions: ['Find an expert in SaaS', 'How does escrow work?', 'What are the platform fees?']
    };
  }

  const norm = msg.toLowerCase();

  // Greetings check ("hi", "hello", "hey", "greetings")
  if (/^(hi|hello|hey|greetings|good (morning|afternoon|evening))\b/i.test(norm)) {
    return {
      text: `Hello! 👋 How can I assist you on Busicon today? You can search for experts, ask about escrow & SLA refunds, or learn about platform pricing.`,
      suggestions: ['Find SaaS experts', 'How does escrow work?', 'Draft my question']
    };
  }

  // Check 1: Knowledge Base FAQ Match (higher precision for explicit platform questions)
  let bestFaq = null;
  let maxMatchScore = 0;

  for (const faq of KB_FAQ) {
    let score = 0;
    for (const kw of faq.keywords) {
      if (norm.includes(kw)) {
        score += kw.split(' ').length * 2; // multi-word keyword phrases get higher weight
      }
    }
    if (score > maxMatchScore) {
      maxMatchScore = score;
      bestFaq = faq;
    }
  }

  if (bestFaq && maxMatchScore > 0) {
    return {
      text: `**${bestFaq.title}**\n\n${bestFaq.text}`,
      suggestions: bestFaq.suggestions
    };
  }

  // Check 2: Expert Search intent ("find expert", "recommend", "looking for saas", "d2c advice", "marketing", etc.)
  const isExpertSearch = /(?:find|search|show|recommend|who|looking for|need|expert|consultant|advisor|guru|help with|price|free|under \d+|saas|d2c|marketing|retail|finance|logistics|food|export|edtech|fashion|agritech)/i.test(norm);

  if (isExpertSearch) {
    const experts = await findExperts(msg);
    if (experts.length > 0) {
      return {
        text: `Here are top recommended expert${experts.length > 1 ? 's' : ''} matching your search:`,
        cards: experts,
        suggestions: ['How does session payment work?', 'What is the SLA auto-refund policy?', 'Help me draft my question']
      };
    }
  }

  // Check 3: Default guidance if query wasn't matched
  const defaultExperts = await findExperts('');
  return {
    text: `I'm here to help you get maximum value from Busicon! You can ask me to search experts by industry (e.g. *D2C, SaaS, Marketing, Finance*), ask about **Escrow & SLA auto-refund safety**, or learn how payments work.`,
    cards: defaultExperts.slice(0, 2),
    suggestions: ['Find SaaS experts', 'How does escrow work?', 'What is the platform fee?']
  };
}

/* ---------------- FUTURE-PROOF LLM ADAPTER HOOK ---------------- */
async function processQueryWithLLMFallback({ user, message, history }) {
  const llmKey = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY;
  if (llmKey) {
    try {
      // External LLM integration hook
    } catch (e) {
      console.error('[Chatbot LLM Error - falling back to KB engine]:', e.message);
    }
  }
  return processQuery({ user, message, history });
}

module.exports = {
  processQuery: processQueryWithLLMFallback,
  findExperts,
  KB_FAQ
};
