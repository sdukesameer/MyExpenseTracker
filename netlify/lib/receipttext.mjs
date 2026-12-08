// ---------------------------------------------------------------------------
//  Receipt text -> rows, for the OCR.space reader
//
//  The vision models read a receipt and answer with rows. OCR.space only
//  answers with text, line by line, so this turns that text into the same
//  { name, qty, totalPaise, kind } rows scan.mjs returns.
//
//  It is the last resort, used only when every vision model has failed, and
//  the app says so: character recognition can read ₹ as a digit and drop a
//  decimal point. Two things keep that from doing harm:
//    • on a line with two prices (MRP struck through, then the price paid)
//      the smaller is taken, which is also the safer error;
//    • when the expense came from a bank alert, the bank's amount is kept and
//      only the item names are used (scan.js).
//
//  Typical quick-commerce layout, one field per line:
//      Amul Taaza Toned Milk        <- name
//      500 ml                       <- pack size: not a quantity, skipped
//      2 units   ₹54  ₹58           <- qty, price paid, struck MRP
// ---------------------------------------------------------------------------

// The rupee sign as OCR tends to see it: ₹, Rs, INR, and the stray glyphs it
// becomes (` or ¥ or ?), but never a bare digit — that is a guess too far.
const MONEY = /(?:₹|rs\.?|inr|`|¥|\?)\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi;
// A price at the end of a line with no sign: 54.00, or 54 after a gap.
const TRAILING = /(?:^|\s)(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+\.\d{2}|\d{1,5})\s*$/;

const SKIP = new RegExp('\\b(' + [
  'total', 'sub ?total', 'grand total', 'item total', 'bill total', 'to pay', 'amount paid',
  'net amount', 'you saved', 'saved', 'savings', 'discount', 'coupon', 'offer',
  'order (?:id|no|number|#)', 'invoice', 'bill no', 'gstin', 'fssai', 'cin', 'pan',
  'address', 'deliver(?:ed|ing)? (?:to|at|in|by)', 'arriving', 'paid (?:via|using|by|with)',
  'payment', 'upi', 'txn', 'transaction', 'phone', 'mobile', 'cashier', 'counter',
  'cash', 'change', 'balance', 'round(?:ing)? ?off', 'thank', 'visit again', 'download',
  'rate us', 'help', 'support', 'reorder', 'cancel', 'refund',
].join('|') + ')\\b', 'i');

const FEE = /\b(fee|fees|charges?|delivery|handling|platform|packaging|packing|surge|rain|tip|gst|cgst|sgst|igst|tax|cess|convenience|service)\b/i;
const SIZE_ONLY = /^\(?\s*\d+(?:\.\d+)?\s*(?:x\s*\d+(?:\.\d+)?\s*)?(?:g|gm|gms|grams?|kg|kgs|ml|l|ltr|litres?|liters?|pcs?|pieces?|pack|packs|pc|units?|nos?|dozen|sachets?|bottles?|cans?)\b.*$/i;
const QTY = /(?:\bx\s?(\d{1,2})\b|\b(\d{1,2})\s?(?:units?|nos?|qty)\b|\bqty[:.\s]*(\d{1,2})\b)/i;
const DATE_TIME = /\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b|\b\d{1,2}:\d{2}\b/;

function toPaise(text) {
  const n = Number(String(text).replace(/,/g, ''));
  return isFinite(n) ? Math.round(n * 100) : 0;
}

function pricesIn(line) {
  const found = [];
  let m;
  MONEY.lastIndex = 0;
  while ((m = MONEY.exec(line))) found.push(toPaise(m[1]));
  if (!found.length) {
    const t = line.match(TRAILING);
    // A bare trailing number only counts when there are words before it:
    // "Onion 1 kg" ends in a size, "Onion   42" ends in a price.
    if (t && /[a-z]{3}/i.test(line.slice(0, t.index)) && !SIZE_ONLY.test(line.slice(t.index).trim() + ' ')) {
      found.push(toPaise(t[1]));
    }
  }
  return found.filter((p) => p > 0 && p <= 100000000);
}

function nameOf(line) {
  return line
    .replace(MONEY, ' ')
    .replace(QTY, ' ')
    .replace(/(?:^|\s)\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?\s*$/, ' ')
    .replace(/\b(?:mrp|free)\b/gi, ' ')
    .replace(/[|•·*_=~<>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–:.,]+|[\s\-–:.,]+$/g, '')
    .trim();
}

const hasWords = (s) => /[a-z]{3}/i.test(s);

/** OCR.space ParsedText (one or more images, joined) -> rows. */
export function receiptTextToRows(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\t+/g, '  ').replace(/\s+$/, '').trim())
    .filter(Boolean);

  const rows = [];
  let pendingName = '';
  let pendingQty = 0;

  const push = (name, qty, paise) => {
    const clean = name.slice(0, 120);
    if (!clean || !hasWords(clean) || paise <= 0) return;
    rows.push({
      name: clean,
      qty: Math.min(99, Math.max(1, qty || 1)),
      totalPaise: paise,
      kind: FEE.test(clean) ? 'fee' : 'item',
    });
  };

  for (const line of lines) {
    if (SKIP.test(line) && !FEE.test(line)) { pendingName = ''; pendingQty = 0; continue; }
    if (DATE_TIME.test(line) && !pricesIn(line).length) continue;
    if (/\bfree\b/i.test(line) && FEE.test(line)) { pendingName = ''; continue; }

    const prices = pricesIn(line);
    const q = line.match(QTY);
    let qty = q ? Number(q[1] || q[2] || q[3]) : 0;
    let name = nameOf(line);
    // A shop bill's columns: "TATA SALT 1KG   1   28.00" — the small number
    // left between the name and the price is the quantity column.
    const column = prices.length && !qty ? name.match(/\s(\d{1,2})$/) : null;
    if (column) {
      qty = Number(column[1]);
      name = name.slice(0, column.index).trim();
    }
    const isSize = SIZE_ONLY.test(name) || !hasWords(name);

    if (prices.length) {
      // MRP struck through beside the price paid: the smaller one was paid.
      const paid = Math.min(...prices);
      if (!isSize && hasWords(name)) {
        push(name, qty || pendingQty, paid);
      } else if (pendingName) {
        push(pendingName, qty || pendingQty, paid);
      }
      pendingName = '';
      pendingQty = 0;
      continue;
    }

    if (qty && isSize) { pendingQty = qty; continue; }
    if (isSize) continue;
    // A name with its price still to come. The nearest name above a price
    // wins: a heading or a wrapped first half is the line that gets dropped.
    pendingName = name;
    if (qty) pendingQty = qty;
  }

  // Several screenshots of one order overlap: the same line twice is one line.
  const seen = new Set();
  const unique = rows.filter((r) => {
    const key = r.name.toLowerCase().replace(/\s+/g, ' ') + '|' + r.totalPaise;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.filter((r) => r.kind === 'item').concat(unique.filter((r) => r.kind === 'fee'));
}
