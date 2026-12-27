// ---------------------------------------------------------------------------
//  Read an Indian bank alert: did money leave, how much, to whom, and when
//
//  Plain regular expressions, deliberately. A model would read more formats,
//  but auto-capture runs on every SMS and email a phone forwards — dozens a
//  day — and it has to stay free and answer in milliseconds. Banks also send
//  the same few templates for years, so a pattern that works keeps working.
//
//  The cost of a mistake is lopsided, and the rules lean accordingly:
//
//    A missed debit costs nothing new — the expense is simply not offered,
//    which is where things stood before auto-capture existed.
//
//    A false debit costs a notification the person has to dismiss, and a
//    stream of those (OTPs, offers, autopay reminders) teaches them to ignore
//    every notification, real ones included.
//
//  So anything that might not be money actually leaving is ignored, with a
//  short human reason the caller can show or log.
//
//  tests/capture.test.mjs carries a corpus of real-shaped messages from the
//  major banks. When a bank changes a template, add the new one there first.
// ---------------------------------------------------------------------------

import { createHash } from 'node:crypto';

const MAX_AMOUNT = 1000000;        // the same cap the expenses table enforces
const MAX_AGE_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

/* ===========================================================================
   What kind of message is this
   =========================================================================== */

// Footers that *mention* the words we screen for. "Never share your OTP"
// closes plenty of genuine debit alerts, and an email footer saying "HDFC
// Bank never asks for your PIN" is not a request for anything. Cut to the
// end of the sentence so they cannot trip the checks below.
const WARNINGS = new RegExp([
  "\\b(?:never|do not|don't|dont|not to|will not|won't|does not|doesn't)\\s+(?:ever\\s+)?" +
    '(?:share|disclose|tell|give|reveal|ask|asks|call|calls|request|requests)\\b[^.\\n]*',
  '\\bin case of\\b[^.\\n]*',
].join('|'), 'gi');

const OTP = /\b(?:otp|one[\s-]?time[\s-]?password|verification code|security code)\b/i;

// "Amount if debited will be refunded" sits inside failed-UPI messages, which
// is why this runs before any debit word is looked for.
const FAILED = /\b(?:declined|failed|unsuccessful|not successful|could not be (?:processed|completed)|was not (?:processed|completed)|rejected)\b/i;

// UPI collect requests carry an amount, a payee and often "will be debited".
// Nothing has moved until the person approves it in their UPI app — and
// approving produces its own debit alert, which is the one to capture.
const REQUEST = /\b(?:has|have)\s+requested\b|\brequested\s+(?:money|payment|rs\.?|inr|₹)|\bcollect\s+request\b|\b(?:payment|money|upi)\s+request\b|\brequest(?:ing)?\s+(?:for|of)\s+(?:rs\.?|inr|₹)|\bon approving\b|\bapprove\b[^.\n]{0,40}\b(?:request|payment)\b/i;

// Autopay heads-ups, statement and bill reminders. An executed autopay debit
// ("debited ... towards NETFLIX via e-mandate") is a real payment and must
// get through, so "mandate" alone is not enough — only setting one up is.
const REMINDER = new RegExp([
  '\\bwill\\s+be\\s+(?:auto[\\s-]?)?(?:debited|deducted|charged|paid|processed|presented)\\b',
  '\\b(?:to be|being)\\s+debited\\b',
  '\\b(?:is|are|falls|fall)\\s+due\\b',
  '\\bdue\\s+(?:on|by|date|today|tomorrow)\\b',
  '\\b(?:total|min(?:imum)?|amount|amt|payment|bill)\\s+due\\b',
  '\\bmandate\\b[^.\\n]{0,60}\\b(?:created|registered|set\\s?up|successful(?:ly)?|approved|activated|registration|modified|revoked|cancelled)\\b',
  '\\b(?:create|created|register(?:ed)?|set\\s?up|setup|approve[ds]?)\\b[^.\\n]{0,40}\\bmandate\\b',
  '\\bupcoming\\b',
  '\\breminder\\b',
  '\\bscheduled\\s+(?:for|on)\\b',
  '\\bensure\\s+(?:sufficient|adequate|enough)\\b',
].join('|'), 'i');

// Unmistakable marketing. Checked only near the top, because a genuine
// alert email can carry a banner offer far below the transaction itself.
const PROMO_STRONG = /\b(?:win|offers?|t\s?&\s?cs?|use code|promo code|apply now|pre-?approved|congratulations|hurry|limited period)\b/i;
// Softer marketing ("get Rs 500 cashback"). Only decisive when nothing says
// money left: "Spent Rs 1299 ... you earned 12 reward points" is a debit.
const PROMO_SOFT = /\b(?:get|earn|avail|grab|enjoy|spend|shop|save)\b[^.\n]{0,40}\b(?:cashback|discount|off|rewards?|vouchers?)\b/i;

// "Debit Card" names a card, not an event, and appears in credit alerts too.
// "from your A/c" is how IMPS/NEFT alerts say it ("IMPS of Rs 5,000 from
// your A/c XX1234 to ..."); a credit says "to your A/c", or "received" first.
const DEBIT = /\b(?:debit(?:ed)?(?!\s+card)|spent|sent|paid|withdrawn|withdrawal|purchase[ds]?|txn\s+of|transaction\s+of|charged|transferred|deducted|used\s+(?:for|at)|(?:thank you|thanks) for using|from\s+your\s+(?:a\/c|acct|account|ac))\b/i;
const CREDIT = /\b(?:credited|received|refund(?:ed)?|cashback|reversed|reversal|deposited|added to your)\b/i;
const BALANCE = /\b(?:bal(?:ance)?|avl|avbl|available)\b/i;

/* ===========================================================================
   Amount
   =========================================================================== */

const NUM = '([0-9][0-9,]*(?:\\.[0-9]{1,2})?)';
// ₹450, Rs.450, Rs 450, Rs:450, INR 450, INR450 — with Indian grouping
// (1,23,456.50) as often as not.
const CURRENCY_AMOUNT = new RegExp('(?:₹|\\brs\\.?|\\binr)\\s*[:.]?\\s*' + NUM, 'gi');
// SBI's UPI alert has no currency at all: "debited by 450.0 on date 03Dec26".
const BARE_AMOUNT = new RegExp(
  '\\b(?:debited|deducted|spent|paid|sent|withdrawn|charged|transferred)\\s+(?:by|for|with|of)?\\s*' +
  NUM + '(?![0-9])', 'i');
// Nearly every alert ends with the balance or the remaining card limit, and
// on a card alert that number is usually the larger and the later one — but
// not always the later one, so anything that reads as a balance is skipped
// wherever it sits.
const BALANCE_BEFORE = /(\bbal\b|balance|\bavl|\bavbl|available|\blimit)/i;

const toNumber = (s) => {
  const n = Number(String(s).replace(/,/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};
const inRange = (n) => n > 0 && n <= MAX_AMOUNT;

function findAmount(text) {
  let prevEnd = 0;
  for (const m of text.matchAll(CURRENCY_AMOUNT)) {
    // The look-back stops at the previous amount: in "Avl Bal Rs 12,345.67
    // after Rs.300 debited", "Bal" belongs to the first number, not the second.
    const before = text.slice(Math.max(prevEnd, m.index - 25), m.index);
    prevEnd = m.index + m[0].length;
    if (BALANCE_BEFORE.test(before)) continue;
    const n = toNumber(m[1]);
    if (inRange(n)) return n;
  }
  const bare = text.match(BARE_AMOUNT);
  if (bare) {
    const n = toNumber(bare[1]);
    if (inRange(n)) return n;
  }
  return null;
}

/* ===========================================================================
   Date

   Everything here is a calendar day in India. A date the message cannot
   vouch for — none, unreadable, in the future, or older than the window —
   becomes the day it arrived, which is right for almost every alert anyway:
   banks send them within seconds.
   =========================================================================== */

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

// Day first, always: this is India, and 03/12/26 is the 3rd of December.
const DATE_FORMATS = [
  // 03/12/26, 03-12-26, 03/12/2026, 03-12-2026
  { re: /\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4}|\d{2})(?!\d)/g, ymd: (m) => [m[3], m[2], m[1]] },
  // 2026-12-03, and HDFC's 2026-12-03:14:22:10
  { re: /\b(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})(?!\d)/g, ymd: (m) => [m[1], m[2], m[3]] },
  // 03.12.2026 — only with a four-digit year, or "Rs.1.50.00" would be a date
  { re: /\b(\d{1,2})\.(\d{1,2})\.(\d{4})(?!\d)/g, ymd: (m) => [m[3], m[2], m[1]] },
  // 03-Dec-26, 03 Dec 2026, 3rd December, 2026, and SBI's 03Dec26
  // (not "03 Dec 14:22", where 14 is the hour)
  { re: new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-\\/]?' + MON + '(?![a-z])\\.?[\\s\\-\\/,]*(\\d{4}|\\d{2})(?![\\d:])', 'gi'),
    ymd: (m) => [m[3], m[2], m[1]] },
  // Dec 03, 2026
  { re: new RegExp('\\b' + MON + '(?![a-z])\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?!\\d)', 'gi'),
    ymd: (m) => [m[3], m[1], m[2]] },
];

function toIso(y, mo, d) {
  let year = Number(y);
  if (String(y).length === 2) year += 2000;
  const month = /^\d+$/.test(mo) ? Number(mo) : MONTHS[String(mo).slice(0, 3).toLowerCase()];
  const day = Number(d);
  if (!year || !month || !day) return null;
  const t = new Date(Date.UTC(year, month - 1, day));
  // Date.UTC rolls 31/02 over into March; a real date survives the round trip.
  if (t.getUTCFullYear() !== year || t.getUTCMonth() !== month - 1 || t.getUTCDate() !== day) return null;
  return t.toISOString().slice(0, 10);
}

// Jupiter and Fi write "on 03 Dec" with no year at all.
const NO_YEAR = new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-\\/]?' + MON + '(?![a-z])', 'gi');

// The first real date in the message, and where it ends — the merchant on an
// ICICI card alert is the word that follows it.
function findDate(text, now) {
  const found = [];
  for (const f of DATE_FORMATS) {
    for (const m of text.matchAll(f.re)) {
      const [y, mo, d] = f.ymd(m);
      const iso = toIso(y, mo, d);
      if (iso) found.push({ iso, index: m.index, end: m.index + m[0].length });
    }
  }
  found.sort((a, b) => a.index - b.index);
  if (found.length) return found[0];

  // Only when nothing carries a year. It is this year in India — or last
  // year, when "03 Dec" read in January would otherwise be eleven months
  // ahead.
  const m = NO_YEAR.exec(text);
  NO_YEAR.lastIndex = 0;
  if (!m) return null;
  const today = istToday(now);
  const year = Number(today.slice(0, 4));
  let iso = toIso(year, m[2], m[1]);
  if (iso && iso > today) iso = toIso(year - 1, m[2], m[1]);
  return iso ? { iso, index: m.index, end: m.index + m[0].length } : null;
}

// The moment of the payment in seconds, when the alert prints one right after
// the date: "On 2026-12-03:14:22:10", "on *03 Dec, 2026 at 14:22:10*". Only for
// comparing two alerts with each other, so the time zone does not matter.
function findMoment(text, date) {
  if (!date) return null;
  const m = text.slice(date.end).match(/^(?::|,?\s+(?:at\s+)?)([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?!\d|\s*[ap]m\b)/i);
  return m ? Date.parse(date.iso + 'T' + m[1] + ':' + m[2] + ':' + m[3] + 'Z') / 1000 : null;
}

const IST_DAY = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});

// Today in India. Never the server's local getters: Netlify runs in UTC, and
// between midnight and 05:30 IST that is still yesterday.
export function istToday(now = Date.now()) {
  const parts = Object.fromEntries(IST_DAY.formatToParts(new Date(now)).map((p) => [p.type, p.value]));
  return parts.year + '-' + parts.month + '-' + parts.day;
}

function settleDate(iso, now) {
  const today = istToday(now);
  if (!iso) return today;
  const earliest = new Date(Date.parse(today + 'T00:00:00Z') - MAX_AGE_DAYS * DAY_MS)
    .toISOString().slice(0, 10);
  // ISO dates compare correctly as strings.
  if (iso > today || iso < earliest) return today;
  return iso;
}

/* ===========================================================================
   Merchant — best effort

   Wrong is worse than blank here: the merchant becomes the notification
   title, and "₹450 · a/c XX5678" reads like the app is broken. Every
   candidate is checked, and blank is a perfectly good answer.
   =========================================================================== */

function tidy(s) {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:vpa|m\/s\.?)\s+/i, '')
    .slice(0, 60)
    .replace(/[\s.,;:\-–—!?*\/(]+$/, '')
    .trim();
}

function plausible(s) {
  if (!s) return false;
  if (/@|https?:|www\./i.test(s)) return false;
  // "To check your available balance", "To view recent transactions".
  if (/^(?:check|view|know|manage|report|dispute|block)\s+(?:your|the|this|our|recent)\b/i.test(s)) return false;
  // "support you at every step", "our best services at all times": email prose.
  if (/^(?:every step|all times|any ?time)\b/i.test(s)) return false;
  if (/^(?:your|you|the|a\/c|ac|acct|account|card|xx|\*|mob|mobile|bank|us|block|report|call|on|at|to)\b/i.test(s)) return false;
  if (/\ba\/c\b|\bacct\b/i.test(s)) return false;
  // "UPI/433712345678" or a phone number is not a payee.
  const letters = s.replace(/\b(?:upi|neft|imps|rtgs|ref|refno|no|txn|id)\b/gi, '').replace(/[^a-z]/gi, '');
  return letters.length >= 2;
}

// Ends a merchant name: the next field, or the end of the sentence.
const STOP = '(?=\\s+(?:on|from|via|using|with|for|ref|refno|upi|txn|avl|available|has|is|was|umrn)\\b|[.,;(\\n]|$)';

const MERCHANT_RULES = [
  // IndusInd: "Ref-Billpay/<ref>/Credit Card/SBI Card." — paying off a card.
  // The issuer is often cut short ("Axis Bank Cred"), so it is named afresh.
  (t) => [...t.matchAll(/\bbillpay\/[^\/\n]*\/credit card\/([^.\n]+)/gi)]
    .map((m) => [findBank(m[1]), 'card bill'].filter(Boolean).join(' ')),

  // Axis: UPI/P2M/433712345678/SWIGGY — and UPI/DR/<ref>/NAME/BANK/...,
  // and Federal's UPI-433712345678-SWIGGY.
  (t) => [...t.matchAll(/\bUPI[\/-](?:[A-Z0-9]{2,4}[\/-])?\d{6,}[\/-]([^\/\n-]+?)(?=\.(?:\s|$)|[\/\n-]|$)/gi)].map((m) => m[1]),

  // A cash withdrawal's "merchant" is the machine; its terminal id is noise.
  (t) => (/\b(?:withdrawn|withdrawal)\b/i.test(t) && /\batm\b/i.test(t) ? ['ATM'] : []),

  // ICICI: "Info: FLIPKART." and net banking's "Info: BIL*0012345*SWIGGY.";
  // HDFC: "Info: UPI-SWIGGY."
  (t) => [...t.matchAll(/\binfo\s*[:\-]\s*([^\n]+?)(?=\.(?:\s|$)|\n|$)/gi)].map((m) => infoName(m[1])),

  // ICICI account: "debited for Rs 450.00 on 03-Dec-26; SWIGGY credited."
  (t) => [...t.matchAll(/;\s*([^;\n]+?)\s+credited\b/gi)].map((m) => m[1]),

  // A UPI handle. The name printed after it beats the handle ("to VPA
  // zomato@hdfcbank ZOMATO LIMITED on"); failing that, the part before the @
  // usually is the merchant ("to swiggy@icici on"). The domain may not
  // contain a dot, which is what tells a handle from an email address in a
  // footer ("write to support@hdfcbank.net").
  (t) => {
    const out = [];
    for (const m of t.matchAll(/\b(?:to|vpa|towards)\s*:?\s*(?:vpa\s+)?([\w.\-]{2,})@([a-z][a-z0-9]{1,20})(?![\w@]|\.[a-z])/gi)) {
      const after = t.slice(m.index + m[0].length);
      const name = after.match(/^[ \t]+(?!(?:on|ref|upi|from|via|at|is|has|for)\b)([a-z][a-z&'. ]{1,58}?)(?=\s+(?:on|ref|upi|from|via)\b|[.,;(\n]|$)/i);
      if (name) out.push(name[1]);
      out.push(m[1]);
    }
    return out;
  },

  // A payee known only by a phone-number handle, or a masked one: "Paid to
  // ******1666@ybl", "******t0tr@pty". The last characters still tell one payee from another,
  // which is what remembering "that is the tea stall" needs. It also has to be
  // settled here, before the loose "to …" rule reads the email's prose instead.
  // "******.rzp@rxairtel" is any shop that uses Razorpay, so it stays blank.
  (t) => [...t.matchAll(/\b(?:to|vpa|towards)\s*:?\s*(?:vpa\s+)?(?:[x*•]{2,}(?=[a-z\d._-]{3,6}@)|\d*(?=\d{4}@))([a-z\d._-]{3,6})@[a-z][a-z0-9]{1,20}(?![\w@]|\.[a-z])/gi)]
    .map((m) => ({ exact: /^[._-]?rzp$/i.test(m[1]) ? '' : 'UPI ••' + m[1] })),

  // SBI: "trf to SWIGGY Refno 433712345678"
  (t) => [...t.matchAll(new RegExp('\\btrf\\s+to\\s+(.+?)' + STOP, 'gi'))].map((m) => m[1]),

  // HDFC's card email: "Credit Card ending 1234 towards AMAZON on". Ahead of the
  // "To ..." line below, which in that email is "To check your available
  // balance". Other uses of "towards" come later: it is also a word in prose.
  (t) => [...t.matchAll(new RegExp('\\bending\\s+\\S*\\d{3,}\\s+towards\\s+(.+?)' + STOP, 'gi'))].map((m) => m[1]),

  // HDFC's multi-line UPI alert gives the payee a line of its own: "To SWIGGY"
  (t) => [...t.matchAll(/(?:^|\n)[ \t]*to[ \t]*:?[ \t]+([^\n]+)/gi)].map((m) => m[1]),

  // ICICI card: "on 03-Dec-26 on AMAZON. Avl Limit" — the name right after the
  // date. Handled by the caller, which knows where the date ended.
  null,

  // Card spends: "At AMAZON On 2026-12-03", "at DMART on 03/12/26". A time
  // ("at 14:22:10") is not a place.
  (t) => [...t.matchAll(new RegExp('\\bat\\s+(?!\\d)(.+?)' + STOP, 'gi'))].map((m) => m[1]),

  // "charged INR 199.00 towards SPOTIFY on", "towards NETFLIX via e-mandate"
  (t) => [...t.matchAll(new RegExp('\\btowards\\s+(?!your\\b|the\\b)(.+?)' + STOP, 'gi'))].map((m) => m[1]),

  // "Paid Rs.120 to UBER INDIA from Paytm ..." — last, because "to" is also
  // in "SMS BLOCK to 7308080808" and "credited to a/c XX5678".
  (t) => [...t.matchAll(new RegExp('\\bto\\s+(?!(?:your|you|the|a\\/c|acct|account|ac|mobile|us)\\b)(.+?)' +
    STOP.replace('on|from', 'on|at|from'), 'gi'))].map((m) => m[1]),
];

function findMerchant(text, date) {
  for (const rule of MERCHANT_RULES) {
    const candidates = rule ? rule(text) : afterDate(text, date);
    for (const c of candidates) {
      if (c && c.exact != null) return c.exact;
      const name = tidy(c);
      if (plausible(name)) return name;
    }
  }
  return '';
}

// The payee inside an "Info:" field, which is a channel code, a reference
// and a name glued together in whatever order the bank's core system uses.
const CHANNELS = /^(?:upi|neft|imps|rtgs|pos|ecom|bil|ach|nach|ift|mmt|p2m|p2a|dr|cr)$/i;
function infoName(value) {
  const parts = String(value).split(/[*\/]|-(?=\d)|(?<=\d)-|(?<=^(?:upi|neft|imps|rtgs|pos|ecom|bil|ach|nach))-/i)
    .map((p) => p.trim())
    .filter((p) => /[a-z].*[a-z]/i.test(p) && !CHANNELS.test(p));
  return parts[0] || '';
}

function afterDate(text, date) {
  if (!date) return [];
  const m = text.slice(date.end).match(
    /^[\s,]*(?:on|at)\s+(?!\d)(.+?)(?=\s*(?:\.\s|\.$|\n|$)|\s+(?:avl|available|ref|on|via|from|for)\b)/i);
  return m ? [m[1]] : [];
}

/* ===========================================================================
   Account, bank, reference
   =========================================================================== */

// "A/C *1234", "A/c XX1234", "A/c no. XX1234", "Acct XX123", "AC X1234",
// "account **1234", "A/c ...1234", "Card XX1234", "Card 1234", "Card ending 1234".
const ACCOUNT = /\b(a\/c|acct|account|ac|\w*card)\b\.?\s*(?:no\.?|number|num)?\s*\(?(?:ending(?:\s+(?:with|in))?)?\s*[:\-]?\s*(?:\d{0,4}[x*•]{2,})?[x*•.]*\s*(\d{3,18})(?!\d)/i;

const BANKS = [
  ['HDFC', /\bhdfc/i],
  ['ICICI', /\bicici/i],
  ['SBI', /\bsbi|\bstate bank\b/i],
  ['Axis', /\baxis\b/i],
  ['Kotak', /\bkotak/i],
  ['IDFC', /\bidfc/i],
  ['Yes Bank', /\byes\s?bank\b/i],
  ['IndusInd', /\bindusind/i],
  ['PNB', /\bpnb\b|\bpunjab national\b/i],
  ['BoB', /\bbank of baroda\b|\bbob\b|\bbobcard/i],
  ['Federal', /\bfederal\b/i],
  ['AU', /\bau\s+(?:small\s+finance\s+)?bank\b|\bau sfb\b/i],
  ['RBL', /\brbl\b/i],
  ['Canara', /\bcanara\b/i],
  ['Union', /\bunion bank\b/i],
  ['Paytm', /\bpaytm\b/i],
  ['Airtel', /\bairtel\b/i],
  ['Jupiter', /\bjupiter\b/i],
  // Case-sensitive, and not after a hyphen: "fi" is too short to trust otherwise.
  ['Fi', /(?<![\w-])Fi(?:\s+Money)?\b/],
  ['Slice', /\bslice\b/i],
  ['OneCard', /\bone\s?card\b/i],
  ['Amex', /\bamex\b|\bamerican express\b/i],
  ['HSBC', /\bhsbc\b/i],
  ['Standard Chartered', /\bstandard chartered\b|\bstanchart\b|\bscb\b/i],
  ['Citi', /\bciti(?:bank)?\b/i],
];

// The bank named first. Payee handles and links are removed beforehand:
// Kotak's own alert says "to swiggy@icici", and that is not an ICICI account.
function findBank(text) {
  const t = text.replace(/\S+@\S+/g, ' ').replace(/https?:\/\/\S+/gi, ' ');
  let best = null;
  for (const [name, re] of BANKS) {
    const m = t.match(re);
    if (m && (!best || m.index < best.index)) best = { name, index: m.index };
  }
  return best ? best.name : '';
}

// "HDFC Bank XX1234" names no account type at all. Only with the masking
// characters, or "Canara Bank 18004250018" would be an account ending 0018.
const BANK_MASKED = /\bbank\s+[x*•.]+(\d{3,6})(?!\d)/i;

function findAccount(text, bank) {
  const m = text.match(ACCOUNT);
  if (!m) {
    const b = text.match(BANK_MASKED);
    return b ? (bank || 'A/c') + ' ••' + b[1].slice(-4) : '';
  }
  const last = m[2].slice(-4);
  if (/card/i.test(m[1])) {
    // "OneCard Card ••1234" says it twice.
    if (/card$/i.test(bank)) return bank + ' ••' + last;
    return (bank ? bank + ' ' : '') + 'Card ••' + last;
  }
  return (bank || 'A/c') + ' ••' + last;
}

// The UPI reference (RRN) is the same number in the SMS and in the email for
// one payment, which is what lets the two be recognised as one transaction.
const REFS = [
  /\bUPI[\/-](?:[A-Z0-9]{2,4}[\/-])?(\d{6,})/i,
  /\b(?:upi\s*ref(?:erence)?(?:\s*(?:no|number))?|ref(?:erence)?\s*(?:no|number|#|id)?|refno|rrn|utr(?:\s*no)?|txn\s*(?:id|no)|upi)\b\.?\s*[:.#-]?\s*(?:is\s+)?(\d{6,})(?!\d)/i,
];

function findRef(text) {
  for (const re of REFS) {
    const m = text.match(re);
    if (m) return m[1];
  }
  return '';
}

/* ===========================================================================
   Uber trip receipts

   Not a bank alert, but the only record of a ride paid from Uber Cash: that
   balance is prepaid, so the bank says nothing. The receipt never says
   "debited" or "paid", so it is recognised by its own wording instead.
   =========================================================================== */

const UBER_RECEIPT = /\btrip with uber\b|\bthanks for riding\b/i;
const UBER_TOTAL = new RegExp('\\btotal[\\s*:]*(?:₹|rs\\.?|inr)\\s*' + NUM, 'i');
const CLOCK = /\b\d{1,2}:\d{2}(?:\s*[ap]m)?\b/i;

function parseUberReceipt(raw, now) {
  if (!/\buber\b/i.test(raw) || !UBER_RECEIPT.test(raw) || !/\btotal\b/i.test(raw)) return null;
  const text = raw.replace(/<?https?:\/\/[^\s>]+>?/gi, ' ').replace(/\u202f|\u00a0/g, ' ');
  if (/\brefund(?:ed)?\b/i.test(text.split('\n')[0])) return ignore('money coming in, not going out');

  const total = text.match(UBER_TOTAL);
  const amount = total ? toNumber(total[1]) : NaN;
  if (!inRange(amount)) return ignore('no amount found');

  // The first date is the trip's, written "Dec 20, 2026". The payment line's
  // "12/20/26" is month first, and comes later.
  const date = findDate(text, now);

  // "Payments / Uber Cash ₹56.33 / 12/20/26 3:52 PM", possibly several.
  const payments = (text.split(/^[\s*]*payments?[\s*]*$/im)[1] || '').split(/\btrip details\b|\bswitch\b/i)[0];
  const methods = [...payments.matchAll(/^[\s*]*([a-z][^₹\n]*?)[\s*]*(?:₹|\n\s*₹)/gim)].map((m) => tidy(m[1])).filter(Boolean);

  // One ride, one payment, however often its receipt arrives: forwarded, or
  // sent again after a tip. Known by its day and pick-up time.
  const trip = text.split(/\btrip details\b/i)[1] || '';
  const start = trip.match(CLOCK);
  return {
    kind: 'debit',
    amount,
    date: settleDate(date && date.iso, now),
    merchant: 'Uber',
    account: methods[0] || '',
    bank: '',
    ref: '',
    receipt: true,
    // No bank alert will ever arrive for these.
    prepaid: methods.length > 0 && methods.every((m) => /^(?:uber )?cash$/i.test(m)),
    trip: date && start ? 'uber:' + date.iso + ' ' + start[0].toLowerCase().replace(/\s+/g, '') : '',
    payees: ['Uber'],
  };
}

// Rapido's "Your trip with Rapido": a list of labels, each with its value on
// the next line. The fare is the "Selected Price", the only amount it gives.
// It does not say how the ride was paid. Usually that is straight to the
// driver, so the driver's name is kept as one the bank may know the ride by.
function parseRapidoReceipt(raw, now) {
  const id = raw.match(/\bride id[\s*:]*(RD\d{6,})/i);
  if (!id || !/\brapido\b/i.test(raw)) return null;
  const price = raw.match(new RegExp('\\bselected price[\\s*:]*(?:₹|rs\\.?|inr)\\s*' + NUM, 'i'));
  const amount = price ? toNumber(price[1]) : NaN;
  if (!inRange(amount)) return ignore('no amount found');
  const date = findDate(raw.split(/\btime of ride\b/i)[1] || raw, now);
  const driver = raw.match(/\bdriver name[\s*:]*([^\n*]+)/i);
  return {
    kind: 'debit',
    amount,
    date: settleDate(date && date.iso, now),
    merchant: 'Rapido',
    account: '',
    bank: '',
    ref: '',
    receipt: true,
    prepaid: false,
    trip: 'rapido:' + id[1].toLowerCase(),
    payees: ['Rapido', 'Roppen', driver ? driver[1].trim() : ''].filter(Boolean),
  };
}

/* ===========================================================================
   The two exports
   =========================================================================== */

const ignore = (reason) => ({ kind: 'ignore', reason });

export function parseBankMessage(text, { now = Date.now() } = {}) {
  const raw = String(text == null ? '' : text).replace(/\r\n?/g, '\n').trim();
  if (!raw) return ignore('empty message');

  const uber = parseUberReceipt(raw, now);
  if (uber) return uber;
  const rapido = parseRapidoReceipt(raw, now);
  if (rapido) return rapido;

  const core = raw.replace(WARNINGS, ' ');

  if (OTP.test(core)) return ignore('looks like an OTP');
  if (FAILED.test(core)) return ignore('a failed or declined payment');
  if (REQUEST.test(core)) return ignore('a payment request, not a payment');
  if (REMINDER.test(core)) return ignore('a reminder, not a payment');
  if (PROMO_STRONG.test(core.slice(0, 300))) return ignore('looks like an offer or advert');

  const debit = core.match(DEBIT);
  const credit = core.match(CREDIT);
  if (!debit) {
    if (PROMO_SOFT.test(core)) return ignore('looks like an offer or advert');
    if (credit) return ignore('money coming in, not going out');
    if (BALANCE.test(core)) return ignore('a balance alert, not a payment');
    return ignore('does not look like a payment');
  }
  // "Rs 500 credited to your a/c ... sent by RAHUL" mentions sending, but the
  // headline is the credit. ICICI's "debited for Rs 450; SWIGGY credited"
  // leads with the debit, which is the one that counts.
  if (credit && credit.index < debit.index) return ignore('money coming in, not going out');

  // Emails arrive as text squeezed out of HTML: words run together where a tag
  // was ("RAILWAYwith Reference Number: 1930The balance") and bold turned into
  // asterisks ("Paid to *******1666@ybl*"). Masks (two or more) are kept.
  // "RAZ*SWIGGY" is Swiggy, paid through Razorpay; PYU is PayU.
  const plain = raw
    .replace(/\b(?:RAZ|PYU)\*(?=[a-z])/gi, '')
    .replace(/(\S)(with Reference Number)/gi, '$1 $2')
    .replace(/(\d)(The balance)/g, '$1 $2')
    .replace(/(?<![*xX\d])\*(?!\*|\d)|(?<=[a-z.])\*(?!\*)/gi, '');

  const amount = findAmount(raw);
  if (amount == null) return ignore('no amount found');

  const date = findDate(raw, now);
  const bank = findBank(raw);
  return {
    kind: 'debit',
    amount,
    date: settleDate(date && date.iso, now),
    merchant: findMerchant(plain, findDate(plain, now)),
    account: findAccount(plain, bank),
    bank,
    ref: findRef(raw),
    at: findMoment(raw, date),
  };
}

// What makes two deliveries "the same transaction". The bank's reference
// when there is one — so the SMS and the email for one payment collapse into
// one row — and otherwise the text itself, ignoring case and spacing, so a
// forwarder that retries does not create a second.
export function fingerprint(parsed, text) {
  if (parsed && parsed.ref) return 'ref:' + parsed.ref;
  if (parsed && parsed.trip) return parsed.trip;
  const norm = String(text == null ? '' : text).toLowerCase().replace(/\s+/g, ' ').trim();
  return 'txt:' + createHash('sha256').update(norm).digest('hex');
}
