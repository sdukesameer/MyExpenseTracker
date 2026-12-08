// Run from the repo root:  node tests/receipttext.test.mjs
//
// OCR.space hands back text, line by line; netlify/lib/receipttext.mjs turns
// it into the rows a vision model would have given. These are shaped like
// what OCR.space's engine 2 returns for real screenshots.
import { receiptTextToRows } from '../netlify/lib/receipttext.mjs';

let fails = 0;
function check(label, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  const ok = g === w;
  if (!ok) fails++;
  console.log((ok ? '  ✓ ' : '  ✗ ') + label + (ok ? '' : '\n      got  ' + g + '\n      want ' + w));
}
const brief = (rows) => rows.map((r) => [r.name, r.qty, r.totalPaise / 100, r.kind]);

check('quick-commerce order: name, size, qty + paid + struck MRP', brief(receiptTextToRows(`Order summary
Amul Taaza Toned Milk
500 ml
2 units ₹54 ₹58
Onion (Pyaz)
1 kg
1 unit ₹42
Lays Classic Salted Chips 52g    ₹20
Handling Fee ₹9.00
Delivery Fee FREE
Item Total ₹125
Grand Total ₹125
You saved ₹4
Order ID 1234567`)), [
  ['Amul Taaza Toned Milk', 2, 54, 'item'],
  ['Onion (Pyaz)', 1, 42, 'item'],
  ['Lays Classic Salted Chips 52g', 1, 20, 'item'],
  ['Handling Fee', 1, 9, 'fee'],
]);

check('shop bill in columns, tabs between them', brief(receiptTextToRows(
  'RELIANCE SMART\nDate 03/12/26 10:22\nTATA SALT 1KG\t1\t28.00\nSURF EXCEL 500G\t1\t130.00\n' +
  'CGST 2.5% 3.20\nTotal 161.20\nCash 200.00')), [
  ['TATA SALT 1KG', 1, 28, 'item'],
  ['SURF EXCEL 500G', 1, 130, 'item'],
  ['CGST 2.5%', 1, 3.2, 'fee'],
]);

check('Rs and Indian grouping', brief(receiptTextToRows('Philips Trimmer Rs. 1,299.00')),
  [['Philips Trimmer', 1, 1299, 'item']]);

check('two overlapping screenshots: a line seen twice is one line',
  brief(receiptTextToRows('Bread ₹40\nEggs 6 pcs ₹60\nEggs 6 pcs ₹60\nButter ₹56')), [
    ['Bread', 1, 40, 'item'], ['Eggs 6 pcs', 1, 60, 'item'], ['Butter', 1, 56, 'item'],
  ]);

check('nothing priced: nothing', receiptTextToRows('Thank you for shopping\nVisit again'), []);
check('empty text: nothing', receiptTextToRows(''), []);

if (fails) { console.log(`\n❌ ${fails} receipt text check(s) failed`); process.exit(1); }
console.log('\n✅ All receipt text checks passed');
