// Run from the repo root:  node tests/capture.test.mjs
//
// Auto-capture reads bank alerts with regular expressions, and banks do not
// publish their templates — so this is the specification. Every message
// below is shaped like one a bank actually sends (numbers changed). When a
// bank changes its wording, paste the new alert in here first, watch it
// fail, then fix netlify/lib/txnparse.mjs.
//
// The negatives matter as much as the positives: an OTP or an autopay
// reminder turned into "₹649 · NETFLIX — what was it for?" is how people
// learn to ignore the notifications that are real.
import crypto from 'node:crypto';
import { parseBankMessage, fingerprint, istToday } from '../netlify/lib/txnparse.mjs';

let fails = 0;
function check(label, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  const ok = g === w;
  if (!ok) fails++;
  console.log((ok ? '  ✓ ' : '  ✗ ') + label +
    (ok ? '' : '\n      got  ' + g + '\n      want ' + w));
}

// 4 Dec 2026, 12:00 IST. Every date below is read relative to this.
const NOW = Date.UTC(2026, 11, 4, 6, 30);
const parse = (text, now = NOW) => parseBankMessage(text, { now });
const pick = (r) => r.kind === 'debit'
  ? { amount: r.amount, date: r.date, merchant: r.merchant, account: r.account, bank: r.bank, ref: r.ref }
  : r;

/* ===========================================================================
   Debits
   =========================================================================== */

// Bold arrives as asterisks, and "To check ..." starts a line of its own.
const hdfcCardMail = (shop, time) =>
  'A payment was made using your Credit Card\n\nHDFC BANK\n<https://click.example/abc123>\n\nDear Customer,\n\nGreetings from HDFC Bank.\n\n' +
  'We would like to inform you that *Rs. 1299.00* has been debited from your\nHDFC Bank Credit Card ending *1234* towards *' + shop +
  '* on *03 Dec, 2026\nat ' + time + '*.\n\nTo check your available balance, outstanding amount, or view recent\ntransactions, you may use:\n\n' +
  '- *Mycards:*https://mycards.hdfc.bank.in\n\n*Important Note:* If you did not authorise this transaction, please act immediately.';

const DEBITS = [
  ['HDFC UPI, multi-line',
    'Sent Rs.450.00\nFrom HDFC Bank A/C *1234\nTo SWIGGY\nOn 03/12/26\nRef 433712345678\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808',
    { amount: 450, date: '2026-12-03', merchant: 'SWIGGY', account: 'HDFC ••1234', bank: 'HDFC', ref: '433712345678' }],

  ['HDFC credit card',
    'Spent Rs.1299 On HDFC Bank Card 1234 At AMAZON On 2026-12-03:14:22:10.Not You? To Block+Reissue Call 18002323232/SMS BLOCK CC 1234 to 7308080808',
    { amount: 1299, date: '2026-12-03', merchant: 'AMAZON', account: 'HDFC Card ••1234', bank: 'HDFC', ref: '' }],

  ['HDFC credit card email: the shop is after "towards", not in "To check your balance"',
    hdfcCardMail('AMAZON', '14:22:11'),
    { amount: 1299, date: '2026-12-03', merchant: 'AMAZON', account: 'HDFC Card ••1234', bank: 'HDFC', ref: '' }],

  ['HDFC credit card email through a payment gateway: "RAZ*" is not the shop',
    hdfcCardMail('RAZ*SWIGGY', '14:22:11'),
    { amount: 1299, date: '2026-12-03', merchant: 'SWIGGY', account: 'HDFC Card ••1234', bank: 'HDFC', ref: '' }],

  ['"towards" in the small print does not beat the shop',
    'Rs.500 spent on HDFC Bank Card 1234 at DMART on 03-12-2026. Pay in EMIs towards easy repayment.',
    { amount: 500, date: '2026-12-03', merchant: 'DMART', account: 'HDFC Card ••1234', bank: 'HDFC', ref: '' }],

  ['"To view your statement" names nobody',
    'Rs.1299 debited from HDFC Bank Card 1234 On 2026-12-03.\nTo view your statement, open the app',
    { amount: 1299, date: '2026-12-03', merchant: '', account: 'HDFC Card ••1234', bank: 'HDFC', ref: '' }],

  ['ICICI account — "debited for ... ; SWIGGY credited" is a debit',
    'ICICI Bank Acct XX123 debited for Rs 450.00 on 03-Dec-26; SWIGGY credited. UPI:433712345678. Call 18002662 for dispute. SMS BLOCK 123 to 9215676766.',
    { amount: 450, date: '2026-12-03', merchant: 'SWIGGY', account: 'ICICI ••123', bank: 'ICICI', ref: '433712345678' }],

  ['ICICI card — the Avl Limit is not the amount',
    'INR 1,299.00 spent using ICICI Bank Card XX4321 on 03-Dec-26 on AMAZON. Avl Limit: INR 2,34,567.00. If not you, call 1800 2662/SMS BLOCK 4321 to 9215676766.',
    { amount: 1299, date: '2026-12-03', merchant: 'AMAZON', account: 'ICICI Card ••4321', bank: 'ICICI', ref: '' }],

  ['ICICI card, the long form with Info:',
    'Your ICICI Bank Credit Card XX4321 has been used for a transaction of INR 2,499.00 on Dec 03, 2026 at 14:22:10. Info: FLIPKART. The Available Credit Limit on your card is INR 1,23,456.00 and Total Credit Limit is INR 2,00,000.00.',
    { amount: 2499, date: '2026-12-03', merchant: 'FLIPKART', account: 'ICICI Card ••4321', bank: 'ICICI', ref: '' }],

  ['SBI UPI — no currency, date run together',
    'Dear UPI user A/C X1234 debited by 450.0 on date 03Dec26 trf to SWIGGY Refno 433712345678. If not u? call 1800111109. -SBI',
    { amount: 450, date: '2026-12-03', merchant: 'SWIGGY', account: 'SBI ••1234', bank: 'SBI', ref: '433712345678' }],

  ['Axis UPI, multi-line',
    'INR 450.00 debited\nA/c no. XX1234\n03-12-26, 14:22:10\nUPI/P2M/433712345678/SWIGGY\nNot you? SMS BLOCKUPI Cust ID to 919951860002\nAxis Bank',
    { amount: 450, date: '2026-12-03', merchant: 'SWIGGY', account: 'Axis ••1234', bank: 'Axis', ref: '433712345678' }],

  ['Kotak UPI — the payee handle is @icici, the bank is Kotak',
    'Sent Rs.450.00 from Kotak Bank AC X1234 to swiggy@icici on 03-12-26.UPI Ref 433712345678. Not you, https://kotak.com/KBANKT/Fraud',
    { amount: 450, date: '2026-12-03', merchant: 'swiggy', account: 'Kotak ••1234', bank: 'Kotak', ref: '433712345678' }],

  ['SBI ATM withdrawal',
    'Dear Customer, Rs.2,000.00 withdrawn at SBI ATM S1AW000123 from A/c X1234 on 03Dec26. Transaction number 1234. Available Balance Rs.12,345.67. Not you? Call 1800111109',
    { amount: 2000, date: '2026-12-03', merchant: 'ATM', account: 'SBI ••1234', bank: 'SBI', ref: '' }],

  ['HDFC alert email, Indian grouping, payee name after the handle',
    '❗  You have done a UPI txn. Check details!\nDear Customer,\n\nRs.1,23,456.50 has been debited from account **1234 to VPA zomato@hdfcbank ZOMATO LIMITED on 03-12-26. Your UPI transaction reference number is 433712345678.\n\nIf you did not authorize this transaction, please report it immediately by calling 18002586161 or SMS BLOCK UPI to 7308080808.\n\nWarm Regards,\nHDFC Bank\n\nNever share your OTP, PIN or CVV with anyone. HDFC Bank never asks for these details.',
    { amount: 123456.5, date: '2026-12-03', merchant: 'ZOMATO LIMITED', account: 'HDFC ••1234', bank: 'HDFC', ref: '433712345678' }],

  ['SBI debit card at a shop — "Debit Card" is not the debit word',
    'Rs.799.00 spent on your SBI Debit Card ending 1234 at DMART on 03/12/26. Txn Ref 123456789012. If not done by you, call 1800111109',
    { amount: 799, date: '2026-12-03', merchant: 'DMART', account: 'SBI Card ••1234', bank: 'SBI', ref: '123456789012' }],

  ['Kotak credit card, "Txn of"',
    'Txn of INR 349.00 done on Kotak Credit Card XX5678 at NETFLIX on 03-Dec-2026. Avl limit INR 45,000.00. Not you? Call 18602662666',
    { amount: 349, date: '2026-12-03', merchant: 'NETFLIX', account: 'Kotak Card ••5678', bank: 'Kotak', ref: '' }],

  ['Axis credit card, "A transaction of"',
    'A transaction of Rs. 1,500.00 has been made on your Axis Bank Credit Card no. XX9876 at ZOMATO on 03-12-2026 14:22:10 IST. Avl Limit: Rs 48,500. Not you? SMS BLOCK 9876 to 919951860002',
    { amount: 1500, date: '2026-12-03', merchant: 'ZOMATO', account: 'Axis Card ••9876', bank: 'Axis', ref: '' }],

  ['IDFC card, "charged ... towards"',
    'Your IDFC FIRST Bank Credit Card XX1111 has been charged INR 199.00 towards SPOTIFY on 03/12/2026. Available limit: INR 49,801.00',
    { amount: 199, date: '2026-12-03', merchant: 'SPOTIFY', account: 'IDFC Card ••1111', bank: 'IDFC', ref: '' }],

  ['Yes Bank card purchase, ISO date',
    'Purchase of Rs.2,340.00 made using Yes Bank Card XX2222 at BIGBASKET on 2026-12-03. Available limit Rs.47,660.00',
    { amount: 2340, date: '2026-12-03', merchant: 'BIGBASKET', account: 'Yes Bank Card ••2222', bank: 'Yes Bank', ref: '' }],

  ['Paytm, "Paid ... to ... from", 03 Dec 2026',
    'Paid Rs.120 to UBER INDIA from Paytm Payments Bank a/c XX1234 on 03 Dec 2026. Ref: 433712345678',
    { amount: 120, date: '2026-12-03', merchant: 'UBER INDIA', account: 'Paytm ••1234', bank: 'Paytm', ref: '433712345678' }],

  ['an executed autopay is a real debit, even though it says mandate',
    'Rs.649.00 debited from HDFC Bank A/c XX1234 towards NETFLIX via e-mandate on 03-12-26. UMRN HDFC0000012345678',
    { amount: 649, date: '2026-12-03', merchant: 'NETFLIX', account: 'HDFC ••1234', bank: 'HDFC', ref: '' }],

  ['PNB — "debited ... and credited to a/c" is a debit with no payee name',
    'Your A/c XX1234 is debited for Rs.450.00 on 03-12-2026 and credited to a/c XX5678 (UPI Ref no 433712345678). Avl Bal: INR 12,345.00. PNB',
    { amount: 450, date: '2026-12-03', merchant: '', account: 'PNB ••1234', bank: 'PNB', ref: '433712345678' }],

  ['Canara, "Rs:" and the balance after it',
    'A/c *1234 Debited for Rs:450.00 on 03-12-2026 13:22:10 by Mob Bk ref no 433712345678 Avl Bal Rs:12345.00.If not you, Call 1800-425-0018-Canara Bank',
    { amount: 450, date: '2026-12-03', merchant: '', account: 'Canara ••1234', bank: 'Canara', ref: '433712345678' }],

  ['Bank of Baroda — the balance comes first in the dotted form',
    'Rs.450.00 transferred from A/c ...1234 to:UPI/433712345678. Total Bal:Rs.12345.00CR. Avlbl Amt:Rs.12345.00(03-12-2026 14:22:10) - Bank of Baroda',
    { amount: 450, date: '2026-12-03', merchant: '', account: 'BoB ••1234', bank: 'BoB', ref: '433712345678' }],

  ['the amount after a balance is still found',
    'Avl Bal Rs 12,345.67 after Rs.300.00 debited from A/c XX4444 on 02/12/2026 at CHAAYOS. -Federal Bank',
    { amount: 300, date: '2026-12-02', merchant: 'CHAAYOS', account: 'Federal ••4444', bank: 'Federal', ref: '' }],

  ['₹ sign, no bank named',
    '₹85 paid to chaiwala@ybl on 03/12/26. UPI Ref No 433799887766',
    { amount: 85, date: '2026-12-03', merchant: 'chaiwala', account: '', bank: '', ref: '433799887766' }],

  ['HDFC "Update!" with Info: UPI-SWIGGY and a bare "Bank XX1234"',
    'Update! INR 450.00 debited from HDFC Bank XX1234 on 03-DEC-26. Info: UPI-SWIGGY. Avl bal:INR 10,000.00',
    { amount: 450, date: '2026-12-03', merchant: 'SWIGGY', account: 'HDFC ••1234', bank: 'HDFC', ref: '' }],

  ['Federal, UPI-<ref>-NAME',
    'INR 450.00 debited from A/c XX1234 on 03-12-26 for UPI-433712345678-SWIGGY. -Federal Bank',
    { amount: 450, date: '2026-12-03', merchant: 'SWIGGY', account: 'Federal ••1234', bank: 'Federal', ref: '433712345678' }],

  ['HDFC debit card, "Thank you for using"',
    'Thank you for using your HDFC Bank Debit Card ending 1234 for Rs. 500.00 at ZEPTO on 2026-12-03:10:00:00',
    { amount: 500, date: '2026-12-03', merchant: 'ZEPTO', account: 'HDFC Card ••1234', bank: 'HDFC', ref: '' }],

  ['IMPS "from your A/c", no date',
    'IMPS of Rs 5,000.00 from your A/c XX1234 to A/c XX9876 (RAHUL) successful. Ref 433712345678',
    { amount: 5000, date: '2026-12-04', merchant: '', account: 'A/c ••1234', bank: '', ref: '433712345678' }],

  ['Jupiter, a date with no year',
    '₹450 paid to SWIGGY from Jupiter account ••1234 on 03 Dec',
    { amount: 450, date: '2026-12-03', merchant: 'SWIGGY', account: 'Jupiter ••1234', bank: 'Jupiter', ref: '' }],

  ['OneCard is not "OneCard Card"',
    "You've spent Rs. 450 at SWIGGY on your OneCard ending 1234 on 03/12/2026.",
    { amount: 450, date: '2026-12-03', merchant: 'SWIGGY', account: 'OneCard ••1234', bank: 'OneCard', ref: '' }],

  // --- Formats that came through with a wrong or missing shop name (2.1) ---
  ['ICICI RuPay card on UPI: the name stops at the full stop',
    'ICICI Bank Credit Card XX1234 debited for INR 79.00 on 01-Dec-26 for UPI-433712345678-Crunchyr. To dispute call 18001080/SMS BLOCK 1234 to 9215676766',
    { amount: 79, date: '2026-12-01', merchant: 'Crunchyr', account: 'ICICI Card ••1234', bank: 'ICICI', ref: '433712345678' }],

  ['IndusInd UPI: the handle after "towards"',
    'A/C XXXXXXXX1234 debited by Rs 21.00 towards amazonpaybalanceload@apl. RRN:433712345678. Avl Bal:504.64. Not you? Call 18602677777 - IndusInd bank',
    { amount: 21, date: '2026-12-04', merchant: 'amazonpaybalanceload', account: 'IndusInd ••1234', bank: 'IndusInd', ref: '433712345678' }],

  ['IndusInd UPI: a dotted handle is kept whole',
    'A/C XXXXXXXX1234 debited by Rs 50.00 towards shop12.metro@sbi. RRN:433712345678. Avl Bal:867.71. Not you? Call 18602677777 - IndusInd bank',
    { amount: 50, date: '2026-12-04', merchant: 'shop12.metro', account: 'IndusInd ••1234', bank: 'IndusInd', ref: '433712345678' }],

  ['IndusInd: a phone-number handle keeps its last four digits',
    'A/C XXXXXXXX1234 debited by Rs 40.00 towards 9876501666@ybl. RRN:433712345678. Avl Bal:525.64. Not you? Call 18602677777 - IndusInd bank',
    { amount: 40, date: '2026-12-04', merchant: 'UPI ••1666', account: 'IndusInd ••1234', bank: 'IndusInd', ref: '433712345678' }],

  ['IndusInd card bill, SMS',
    'IndusInd A/C **1234 Debited; INR 1,755.84 Ref-Billpay/433712345678/Credit Card/Axis Bank Cred.Bal INR 815.64.Dispute-Call 18602677777-IndusInd Bank',
    { amount: 1755.84, date: '2026-12-04', merchant: 'Axis card bill', account: 'IndusInd ••1234', bank: 'IndusInd', ref: '' }],

  ['IndusInd card bill, email',
    'IndusInd Bank Transaction Alert\n\nDear Customer, Thank you for banking with us. Your IndusInd Bank Account No. 18XXXXXX1234 has been Debited for INR 12,830.67 towards Billpay/433712345678/Credit Card/SBI Card . The balance available in your Account is INR 815.64. \n\nAssuring you of our best services at all times Warm regards, Team IndusInd Bank',
    { amount: 12830.67, date: '2026-12-04', merchant: 'SBI card bill', account: 'IndusInd ••1234', bank: 'IndusInd', ref: '' }],

  ['INDIE email: words run together where the HTML was',
    'Dear Customer,Thank you for banking with us.Your IndusInd Bank Account No. XXXXXXXX1234 has been debited for INR 10.00 towards CITY METRO RAILWAYwith Reference Number: 433712345678The balance available in your Account is INR 357.84. Note: Never share your Card Number, CVV, PIN, OTP with anyone.',
    { amount: 10, date: '2026-12-04', merchant: 'CITY METRO RAILWAY', account: 'IndusInd ••1234', bank: 'IndusInd', ref: '433712345678' }],

  ['HDFC RuPay card email: a masked tail with letters, and an address in the footer',
    'HDFC Bank alert. *Transaction Details:Rs.60.00* has been *debited* from your *RuPay Credit \nCard (ending 1234)*\nPaid to **********a1b2@pty*\nDate: \n\n*02-12-26UPI Transaction Reference Number: 433712345678Important Note:*\nc. Email us at *cc.disputes@hdfc.bank.in*',
    { amount: 60, date: '2026-12-02', merchant: 'UPI ••a1b2', account: 'HDFC Card ••1234', bank: 'HDFC', ref: '433712345678' }],

  ['HDFC RuPay UPI email masked down to Razorpay\'s own ending: nobody is named',
    'HDFC Bank alert. *Transaction Details:Rs.60.00* has been *debited* from your *RuPay Credit \nCard (ending 1234)*\nPaid to **********.rzp@rxairtel*\nDate: \n\n*02-12-26UPI Transaction Reference Number: 433712345678Important Note:*\nc. Email us at *cc.disputes@hdfc.bank.in*',
    { amount: 60, date: '2026-12-02', merchant: '', account: 'HDFC Card ••1234', bank: 'HDFC', ref: '433712345678' }],

  ['HDFC RuPay UPI email: punctuation in what the mask leaves',
    'HDFC Bank alert. *Transaction Details:Rs.60.00* has been *debited* from your *RuPay Credit \nCard (ending 1234)*\nPaid to **********q-12@ybl*\nDate: \n\n*02-12-26UPI Transaction Reference Number: 433712345678Important Note:*\nc. Email us at *cc.disputes@hdfc.bank.in*',
    { amount: 60, date: '2026-12-02', merchant: 'UPI ••q-12', account: 'HDFC Card ••1234', bank: 'HDFC', ref: '433712345678' }],

  ['HDFC RuPay card email: bold as asterisks, masked payee',
    "Dear *Customer*,\n\nGreetings from *HDFC Bank!*\n\nWe're sharing this alert to help you quickly check a recent *UPI \ntransaction* made using your *RuPay Credit Card.*\n\n*Transaction Details:Rs.43.00* has been *debited* from your *RuPay Credit \nCard (ending 1234)*\nPaid to *******1666@ybl*\nDate: \n\n*02-12-26UPI Transaction Reference Number: 433712345678Important Note:*\nIf *you made this transaction,* no action is needed.\nwe are here to support you at \nevery step.",
    { amount: 43, date: '2026-12-02', merchant: 'UPI ••1666', account: 'HDFC Card ••1234', bank: 'HDFC', ref: '433712345678' }],
];

console.log('\n[1] debits');
for (const [label, text, want] of DEBITS) {
  const got = parse(text);
  check(label, pick(got), want);
  if (got.kind === 'debit') check('   kind', got.kind, 'debit');
}

/* ===========================================================================
   Not debits
   =========================================================================== */

const IGNORED = [
  ['OTP', '123456 is your OTP for txn of Rs.450.00 at SWIGGY on HDFC Bank Card XX1234. Valid till 14:30. Do not share OTP with anyone.',
    'looks like an OTP'],
  ['one time password', 'Your one time password for the transaction of INR 2,499.00 on ICICI Bank Card XX4321 is 845123.',
    'looks like an OTP'],
  ['salary credited', 'Rs.85,000.00 credited to HDFC Bank A/c XX1234 on 01-12-26 by NEFT-ACME CORP SALARY. Avl bal Rs.1,00,000.00',
    'money coming in, not going out'],
  ['UPI money received', 'Money Received - INR 500.00 in your HDFC Bank A/c xx1234 by VPA rahul@okaxis on 03-12-26 (UPI 433712345678)',
    'money coming in, not going out'],
  ['credited, then "sent by"', 'Rs.500.00 credited to your A/c XX1234 by UPI. Sent by rahul@okaxis. UPI Ref 433712345678',
    'money coming in, not going out'],
  ['refund', 'Refund of Rs.450.00 for your SWIGGY order has been credited to your ICICI Bank Card XX4321 on 03-Dec-26.',
    'money coming in, not going out'],
  ['card bill payment received', 'Payment of Rs.12,345.00 received towards your ICICI Bank Credit Card XX4321. Thank you.',
    'money coming in, not going out'],
  ['cashback credited', 'Cashback of Rs.50 has been credited to your Paytm wallet.',
    'money coming in, not going out'],
  ['cashback offer', 'Get Rs 500 cashback on your next Swiggy order with HDFC Bank Credit Card! Use code SAVE500. T&C apply.',
    'looks like an offer or advert'],
  ['spend-and-win promo', 'Spend Rs 5000 on your Axis Bank Card this festive season and win an iPhone!',
    'looks like an offer or advert'],
  ['autopay reminder', 'Rs.649.00 will be debited from your HDFC Bank A/c XX1234 on 05-12-26 towards NETFLIX via e-mandate. Ensure sufficient balance.',
    'a reminder, not a payment'],
  ['mandate set up', 'You have successfully created an e-mandate for Rs.1,499.00 towards NETFLIX on HDFC Bank Card XX1234.',
    'a reminder, not a payment'],
  ['UPI collect request', 'SWIGGY has requested money from you on Google Pay. On approving, Rs.450.00 will be debited from your A/c XX1234. UPI Ref 433712345678',
    'a payment request, not a payment'],
  ['declined', 'Your transaction of Rs.4,500.00 on HDFC Bank Card XX1234 at AMAZON was declined due to insufficient limit.',
    'a failed or declined payment'],
  ['failed UPI', 'UPI txn of Rs.450.00 to swiggy@icici from A/c XX1234 has failed. Amount if debited will be refunded in 3 days.',
    'a failed or declined payment'],
  ['balance alert', 'Available balance in your A/c XX1234 as on 03-12-26 is Rs.12,345.67. -SBI',
    'a balance alert, not a payment'],
  ['card bill due', 'Your HDFC Bank Credit Card XX1234 statement: Total due Rs.12,345.00, Min due Rs.620.00. Payment is due on 15-12-26.',
    'a reminder, not a payment'],
  ['a debit with no amount', 'Your HDFC Bank A/c XX1234 was debited. Check the app for details.',
    'no amount found'],
  ['over the cap', 'Rs.25,00,000.00 debited from A/c XX1234 on 03-12-26 towards PROPERTY.',
    'no amount found'],
  ['empty', '   ', 'empty message'],
];

console.log('\n[2] not debits');
for (const [label, text, reason] of IGNORED) {
  check(label, parse(text), { kind: 'ignore', reason });
}

/* ===========================================================================
   Dates
   =========================================================================== */

console.log('\n[3] dates');
const dateOf = (text, now) => parse(text, now).date;
check('2-digit year is 20xx', dateOf('Rs.100 spent at CAFE on 03/12/26'), '2026-12-03');
check('4-digit year', dateOf('Rs.100 spent at CAFE on 03/12/2026'), '2026-12-03');
check('day first: 01/12 is 1 December', dateOf('Rs.100 spent at CAFE on 01/12/26'), '2026-12-01');
check('03 Dec 2026', dateOf('Rs.100 spent at CAFE on 03 Dec 2026'), '2026-12-03');
check('Dec 03, 2026', dateOf('Rs.100 spent at CAFE on Dec 03, 2026'), '2026-12-03');
check('03Dec26', dateOf('Rs.100 debited on date 03Dec26'), '2026-12-03');
check('a future date becomes today in India', dateOf('Rs.100 spent at CAFE on 25/12/26'), '2026-12-04');
check('no date becomes today in India', dateOf('Rs.100 spent at CAFE'), '2026-12-04');
check('older than 60 days becomes today', dateOf('Rs.100 spent at CAFE on 01/09/26'), '2026-12-04');
check('59 days back is kept', dateOf('Rs.100 spent at CAFE on 06/10/26'), '2026-10-06');
check('31/02 is not a date', dateOf('Rs.100 spent at CAFE on 31/02/26'), '2026-12-04');
check('"03 Dec 14:22" — 14 is the hour, not the year',
  dateOf('Rs.100 spent at CAFE on 03 Dec 14:22'), '2026-12-03');
check('no year, read in January, is last December',
  dateOf('Rs.100 spent at CAFE on 30 Dec', Date.UTC(2027, 0, 2, 6, 30)), '2026-12-30');
// 00:30 IST on 4 Dec is still 3 Dec in UTC — the server's own clock.
const justAfterMidnight = Date.UTC(2026, 11, 3, 19, 0);
check('today is India\'s today, not the server\'s', dateOf('Rs.100 spent at CAFE', justAfterMidnight), '2026-12-04');
check('istToday agrees', istToday(justAfterMidnight), '2026-12-04');
check('a date that is today in India is not "the future"',
  dateOf('Rs.100 spent at CAFE on 04/12/26', justAfterMidnight), '2026-12-04');

/* ===========================================================================
   Fingerprints
   =========================================================================== */

console.log('\n[4] fingerprints');
{
  const sms = DEBITS[0][1];
  const email = DEBITS[9][1];
  check('a UPI reference is the fingerprint', fingerprint(parse(sms), sms), 'ref:433712345678');
  check('the SMS and the email for one payment share it',
    fingerprint(parse(sms), sms) === fingerprint(parse(email), email), true);

  const card = DEBITS[1][1];
  const fp = fingerprint(parse(card), card);
  check('no reference: a hash of the text', /^txt:[0-9a-f]{64}$/.test(fp), true);
  check('stable across calls', fingerprint(parse(card), card), fp);
  check('case and spacing do not matter',
    fingerprint(parse(card), '  ' + card.toUpperCase().replace(/ /g, '   ') + '\n'), fp);
  check('a different alert differs',
    fingerprint(parse(DEBITS[3][1]), DEBITS[3][1]) === fp, false);
  check('the hash is sha256 of the normalised text',
    fp, 'txt:' + crypto.createHash('sha256').update(card.toLowerCase().replace(/\s+/g, ' ').trim()).digest('hex'));
}

/* ===========================================================================
   Uber receipts
   =========================================================================== */

console.log('\n[4b] Uber receipts');
const uberMail = ({ total = '56.33', method = 'Uber Cash', at = '3:36 PM' } = {}) =>
  '[Personal] Your Thursday afternoon trip with Uber\nDec 3, 2026\n3:33 PM\nThanks for riding, Mr.\n\n' +
  'Total ₹' + total + '\n\nThanks for riding with Uber!\n₹5.63\nUber One credits earned\nBooking fee\n' +
  '<https://tracking.example/click/abc=>\n₹1.00\nSuggested fare ₹74.33\nPromotion -₹15.00\nUber One credits -₹4.00\n\n' +
  'Payments\n\n' + method + ' ₹' + total + '\n12/3/26 3:52 PM\n\nWant to switch your payment method?\nSwitch\n' +
  'Trip details\nBike Saver\n6.20 kilometres, 15 minutes\n' + at + '\nSector V, Kolkata\n3:52 PM\nMani Square Mall, Kolkata';
{
  const r = parse(uberMail());
  check('the total, not the fare, fee or credits', pick(r),
    { amount: 56.33, date: '2026-12-03', merchant: 'Uber', account: 'Uber Cash', bank: '', ref: '' });
  check('Uber Cash is prepaid, UPI is not', [r.prepaid, parse(uberMail({ method: 'UPI' })).prepaid], [true, false]);
  const fwd = 'Fwd: [Personal] Your trip with Uber\n---------- Forwarded message ---------\nFrom: Uber Receipts <noreply@uber.com>\n' +
    'Date: Thu, 3 Dec 2026 at 3:52 PM\n' + uberMail();
  check('a forwarded copy is the same ride', fingerprint(parse(fwd), fwd), fingerprint(r, uberMail()));
  const later = uberMail({ at: '6:10 PM' });
  check('another ride at the same fare is not', fingerprint(parse(later), later) === fingerprint(r, uberMail()), false);
  check('bold and line breaks around the total', parse(uberMail().replace('Total ₹56.33', '*Total*\n*₹1,056.33*')).amount, 1056.33);
  check('a free ride is ignored', parse(uberMail({ total: '0.00' })), { kind: 'ignore', reason: 'no amount found' });
  check('an Uber offer is still an offer', parse('Uber: Get 50% off, use code RIDE50. Total savings Rs 100').kind, 'ignore');
}

const rapidoMail = ({ id = 'RD17900000000000001', price = '36', driver = 'Asha Kumari Das' } = {}) =>
  'Your trip with Rapido\nBooking History\nCustomer Name\nRider\nRide ID\n' + id + '\nDriver name\n' + driver +
  '\nVehicle Number\nWB00A0000\nTime of Ride\nDec 3rd 2026, 1:12 PM\nSelected Price\n₹ ' + price +
  '\nNew Town, West Bengal 700156, India\n\nRapido does not collect any fee/commission from passengers.\n\n' +
  '*Selected Price refers to the initial price decided between User and\nDrivers';
{
  const r = parse(rapidoMail());
  check('Rapido: the selected price, on the day of the ride', pick(r),
    { amount: 36, date: '2026-12-03', merchant: 'Rapido', account: '', bank: '', ref: '' });
  const fwd = 'Fwd: Your trip with Rapido\nDate: Fri, 4 Dec 2026 at 1:26 PM\n' + rapidoMail();
  check('a forwarded copy: same ride, same day', [fingerprint(parse(fwd), fwd), parse(fwd).date],
    ['rapido:rd17900000000000001', '2026-12-03']);
}

/* ===========================================================================
   The function
   =========================================================================== */

console.log('\n[5] netlify/functions/capture.mjs');

const { generateVapidKeys } = await import('../netlify/lib/webpush.mjs');
const vapidKeys = generateVapidKeys();
Object.assign(process.env, {
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  VAPID_PUBLIC_KEY: vapidKeys.publicKey,
  VAPID_PRIVATE_KEY: vapidKeys.privateKey,
});
const capture = (await import('../netlify/functions/capture.mjs')).default;

// A phone that has notifications on.
const device = (() => {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return {
    ecdh, auth,
    row: { endpoint: 'https://fcm.googleapis.com/fcm/send/phone',
           p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') },
  };
})();

function decrypt(body) {
  const salt = body.subarray(0, 16);
  const idlen = body[20];
  const asPublic = body.subarray(21, 21 + idlen);
  const sealed = body.subarray(21 + idlen);
  const hkdf = (ikm, s, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, n));
  const ikm = hkdf(device.ecdh.computeSecret(asPublic), device.auth,
    Buffer.concat([Buffer.from('WebPush: info\0'), device.ecdh.getPublicKey(), asPublic]), 32);
  const d = crypto.createDecipheriv('aes-128-gcm',
    hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16),
    hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  d.setAuthTag(sealed.subarray(sealed.length - 16));
  const plain = Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]);
  return JSON.parse(plain.subarray(0, plain.length - 1).toString('utf8'));
}

const GOOD_KEY = 'k'.repeat(40);
const OTHER_KEY = 'z'.repeat(40);

// Supabase's REST API and a push service, in memory.
const db = { rows: [], touched: 0, pushes: [], lookups: 0, seen: {}, names: null, namesDown: false };
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  const method = opts.method || 'GET';
  const headers = opts.headers || {};
  if (u.startsWith('https://fcm.googleapis.com/')) {
    db.pushes.push({ headers, body: opts.body });
    return new Response(null, { status: 201 });
  }
  if (!u.startsWith('https://project.supabase.co/rest/v1/')) throw new Error('unexpected call: ' + u);
  if (headers.apikey !== 'service-key') return new Response('{}', { status: 401 });

  if (u.includes('/capture_keys?key=eq.') && method === 'GET') {
    db.lookups++;
    const key = decodeURIComponent(u.split('key=eq.')[1].split('&')[0]);
    return Response.json(key === GOOD_KEY ? [{ user_id: 'u-1', last_seen: db.seen }] : []);
  }
  if (u.includes('/capture_keys?user_id=eq.') && method === 'PATCH') {
    db.touched++;
    const patch = JSON.parse(opts.body);
    if (patch.last_seen) db.seen = patch.last_seen;
    return new Response(null, { status: 204 });
  }
  if (u.includes('/captured_expenses?user_id=eq.u-1&amount=eq.') && method === 'GET') {
    const q = new URL(u).searchParams;
    const [from, to] = q.getAll('txn_date').map((v) => v.slice(4));
    return Response.json(db.rows.filter((r) => 'eq.' + r.amount === q.get('amount') &&
      r.txn_date >= from && r.txn_date <= to));
  }
  if (u.includes('/captured_expenses?user_id=eq.u-1&id=eq.') && u.endsWith('&status=eq.pending') && method === 'PATCH') {
    Object.assign(db.rows.find((r) => r.id === Number(new URL(u).searchParams.get('id').slice(3))), JSON.parse(opts.body));
    return new Response(null, { status: 204 });
  }
  if (u.includes('/captured_expenses?on_conflict=user_id,fingerprint') && method === 'POST') {
    const row = JSON.parse(opts.body);
    if (db.rows.some((r) => r.user_id === row.user_id && r.fingerprint === row.fingerprint)) {
      return Response.json([], { status: 201 });
    }
    row.id = db.rows.length + 1;
    db.rows.push(row);
    return Response.json([{ id: row.id }], { status: 201 });
  }
  if (u.includes('/user_profiles?user_id=eq.u-1&select=names:settings->shopNames')) {
    return db.namesDown ? new Response('{}', { status: 500 }) : Response.json([{ names: db.names }]);
  }
  if (u.includes('/push_subscriptions?user_id=eq.u-1')) return Response.json([device.row]);
  throw new Error('unexpected call: ' + method + ' ' + u);
};

const ENDPOINT = 'https://expenses.example/.netlify/functions/capture';
const post = (body, { headers = {}, query = '' } = {}) => capture(new Request(ENDPOINT + query, {
  method: 'POST',
  headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
  body: typeof body === 'string' ? body : JSON.stringify(body),
}));
const withKey = { Authorization: 'Bearer ' + GOOD_KEY };
const call = async (promise) => {
  const res = await promise;
  return { status: res.status, cors: res.headers.get('access-control-allow-origin'),
           body: res.status === 204 ? null : await res.json() };
};

{
  const r = await call(capture(new Request(ENDPOINT)));
  check('GET says what it can do, and nothing else',
    r, { status: 200, cors: '*', body: { ready: true, push: true, pushKey: vapidKeys.publicKey } });
}
{
  const res = await capture(new Request(ENDPOINT, { method: 'OPTIONS' }));
  check('OPTIONS is a 204 preflight with CORS',
    [res.status, res.headers.get('access-control-allow-origin'),
     /X-Capture-Key/.test(res.headers.get('access-control-allow-headers'))], [204, '*', true]);
}
{
  const r = await call(post({ text: DEBITS[0][1] }));
  check('no key: 401', [r.status, r.body.error, r.cors], [401, 'Missing capture key', '*']);
}
{
  const r = await call(post({ text: DEBITS[0][1] }, { headers: { Authorization: 'Bearer ' + OTHER_KEY } }));
  check('unknown key: 401', [r.status, r.body], [401, { error: 'Unknown capture key' }]);
  check('nothing filed', db.rows.length, 0);
}
{
  const r = await call(post({ text: 'short' }, { headers: { Authorization: 'Bearer short' } }));
  check('a key too short to be real is refused without a lookup', [r.status, db.lookups], [401, 1]);
}
{
  const r = await call(post({ text: IGNORED[0][1] }, { headers: withKey }));
  check('an OTP: 200, not captured, with the reason',
    r, { status: 200, cors: '*', body: { ok: true, captured: false, reason: 'looks like an OTP' } });
  check('the key is marked as used', db.touched, 1);
  check('…and the source is remembered with what came of it',
    [Object.keys(db.seen), db.seen.api && db.seen.api.result], [['api'], 'ignored: looks like an OTP']);
}
{
  const before = db.rows.length;
  const r = await call(post({ ping: true, source: 'email' }, { headers: withKey }));
  check('a ping: 200, nothing filed',
    [r.status, r.body.ping, r.body.captured, db.rows.length], [200, true, false, before]);
  check('…and email now shows as heard from', db.seen.email && db.seen.email.result, 'test ping');
  const t = await call(post('ping', { headers: Object.assign({ 'Content-Type': 'text/plain' }, withKey) }));
  check('the bare text "ping" is a ping too', [t.status, t.body.ping], [200, true]);
  const bad = await call(post({ ping: true }, { headers: { Authorization: 'Bearer ' + OTHER_KEY } }));
  check('a ping with a wrong key is still a 401', bad.status, 401);
}
{
  // receivedAt pins "today" for the parser, so this does not drift with the
  // real clock.
  const r = await call(post({ text: DEBITS[0][1], source: 'SMS', receivedAt: NOW }, { headers: withKey }));
  check('a debit: 201 captured', r, {
    status: 201, cors: '*',
    body: { ok: true, captured: true, id: 1, amount: 450, date: '2026-12-03',
            merchant: 'SWIGGY', account: 'HDFC ••1234', pushed: 1 },
  });
  const row = db.rows[0];
  check('the row', [row.user_id, row.amount, row.merchant, row.source, row.fingerprint],
    ['u-1', 450, 'SWIGGY', 'sms', 'ref:433712345678']);
  check('raw text kept', row.raw_text, DEBITS[0][1]);
  check('sms marked captured', db.seen.sms && db.seen.sms.result, 'captured');

  check('one notification sent', db.pushes.length, 1);
  const msg = decrypt(db.pushes[0].body);
  check('the phone reads "₹450 · SWIGGY"', msg, {
    title: '₹450 · SWIGGY', body: 'What was it for? Tap to file it.',
    url: '/?capture=1', tag: 'capture-1',
  });
}
{
  const r = await call(post({ text: DEBITS[0][1] }, { headers: withKey }));
  check('the same alert again: 200 duplicate, no second notification',
    [r.status, r.body, db.rows.length, db.pushes.length],
    [200, { ok: true, captured: false, duplicate: true }, 1, 1]);
}
{
  const r = await call(post({ text: DEBITS[9][1] }, { headers: withKey }));
  check('its email twin is the same payment', [r.status, r.body.duplicate], [200, true]);
}
{
  const r = await call(post({ message: DEBITS[1][1], receivedAt: '2026-12-03T10:00:00Z', source: 'not ok!' },
    { headers: { 'X-Capture-Key': GOOD_KEY } }));
  check('X-Capture-Key header, "message" field: captured', [r.status, r.body.amount, r.body.merchant], [201, 1299, 'AMAZON']);
  check('an unusable source becomes "api"', db.rows[1].source, 'api');
  check('the title has Indian grouping and no decimals',
    decrypt(db.pushes[1].body).title, '₹1,299 · AMAZON');
}
{
  // No bank reference in either: the card, the amount and the time say it.
  const before = db.rows.length, pushes = db.pushes.length;
  const r = await call(post({ text: hdfcCardMail('AMAZON', '14:22:11') }, { headers: withKey }));
  check('a card email a second after its SMS is the same payment',
    [r.status, r.body.duplicate, db.rows.length - before], [200, true, 0]);
  const later = await call(post({ text: hdfcCardMail('AMAZON', '14:25:40') }, { headers: withKey }));
  check('the same amount on the same card minutes later is another payment', later.status, 201);
  const other = await call(post({ text: hdfcCardMail('AMAZON', '14:22:10').replace('*1234*', '*9999*') }, { headers: withKey }));
  check('…and so is the same moment on another card', other.status, 201);
  const sip = (time, ref) => 'Rs.5000.00 debited from A/c XX1234 on 03-12-2026 ' + time + ' towards FUND HOUSE. Ref ' + ref;
  const sips = [await call(post({ text: sip('06:10:02', '433712345111') }, { headers: withKey })),
    await call(post({ text: sip('06:10:04', '433712345999') }, { headers: withKey }))];
  check('two bank references are two payments, however close', sips.map((x) => x.status), [201, 201]);
  db.rows.length = before;
  db.pushes.length = pushes;
}
{
  const text = 'Rs.1,23,456.50 debited from A/c XX9999 on 03/12/26.';
  const res = await capture(new Request(ENDPOINT + '?key=' + GOOD_KEY + '&source=tasker', {
    method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: text,
  }));
  const body = await res.json();
  check('raw text body, key in the query: captured', [res.status, body.amount, body.merchant], [201, 123456.5, '']);
  check('source from the query', db.rows[2].source, 'tasker');
  check('no merchant: the title is just the amount', decrypt(db.pushes[2].body).title, '₹1,23,456.50');
}
{
  const res = await capture(new Request(ENDPOINT, {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded' }, withKey),
    body: new URLSearchParams({ text: 'Rs.75 spent at CHAI POINT on 03/12/26 using Card XX1111', source: 'form' }).toString(),
  }));
  const body = await res.json();
  check('form-encoded body: captured', [res.status, body.merchant, db.rows[3].source], [201, 'CHAI POINT', 'form']);
}
{
  // An alert with no date of its own, forwarded a day late: it belongs to
  // the day it was received.
  const r = await call(post({ text: 'Rs.60 spent at METRO CARD RECHARGE using Card XX1111',
    receivedAt: Date.UTC(2026, 10, 30, 20, 0) }, { headers: withKey }));
  check('receivedAt (epoch ms) dates an undated alert', r.body.date, '2026-12-01');
}
{
  const r = await call(post({ text: 'x'.repeat(5001) }, { headers: withKey }));
  check('over 5000 characters: 413', r.status, 413);
}
{
  const r = await call(post({ text: '   ' }, { headers: withKey }));
  check('empty text: 400', r.status, 400);
}
{
  const r = await call(post('{not json', { headers: withKey }));
  check('JSON content type with a broken body: 400', r.status, 400);
}
{
  const saved = process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await call(post({ text: DEBITS[0][1] }, { headers: withKey }));
  check('unconfigured: 501 naming the variable', [r.status, r.body.missing], [501, ['SUPABASE_SERVICE_ROLE_KEY']]);
  const g = await call(capture(new Request(ENDPOINT)));
  check('and GET says not ready', g.body.ready, false);
  process.env.SUPABASE_SERVICE_ROLE_KEY = saved;
}
{
  const savedPriv = process.env.VAPID_PRIVATE_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  const before = db.pushes.length;
  const r = await call(post({ text: 'Rs.42 spent at TEA STALL on 02/12/26 using Card XX1111' }, { headers: withKey }));
  check('no VAPID keys: still captured, nothing pushed',
    [r.status, r.body.pushed, db.pushes.length - before], [201, 0, 0]);
  const g = await call(capture(new Request(ENDPOINT)));
  check('and GET says push is off', [g.body.push, g.body.pushKey], [false, null]);
  process.env.VAPID_PRIVATE_KEY = savedPriv;
}
{
  // The notification uses your name for a shop; the stored row keeps the bank's.
  let n = 0;
  const title = async (shop) => {
    const r = await call(post({ text: 'Rs.' + (61 + n++) + ' spent at ' + shop + ' on 02/12/26 using Card XX1111' }, { headers: withKey }));
    return [r.status, decrypt(db.pushes.at(-1).body).title, db.rows.at(-1).merchant];
  };
  db.names = { 'raj stores': 'Chai stall' };
  check('a renamed shop: your name on the phone', await title('RAJ STORES'), [201, '₹61 · Chai stall', 'RAJ STORES']);
  check('a known company: its familiar name', await title('INNOVATIVERETAILCONCEP'), [201, '₹62 · BigBasket', 'INNOVATIVERETAILCONCEP']);
  db.namesDown = true;
  check('names unavailable: still captured, with the bank name', await title('RAJ STORES'), [201, '₹63 · RAJ STORES', 'RAJ STORES']);
  db.namesDown = false;
}
{
  // The same UPI ride from both sides, in either order; then Uber Cash.
  const send = async (text) => (await call(post({ text, source: 'email', receivedAt: NOW }, { headers: withKey }))).body;
  const bank = (rs, ref) => 'Sent Rs.' + rs + '\nFrom HDFC Bank A/C *1234\nTo UBER INDIA SYSTEMS\nOn 03/12/26\nRef ' + ref;
  const upi = (total, at) => uberMail({ total, at, method: 'UPI' });
  check('receipt, then its bank alert: one payment',
    [(await send(upi('81.00', '9:05 AM'))).captured, (await send(bank('81.00', '533712345601'))).duplicate], [true, true]);
  check('bank alert, then its receipt: one payment',
    [(await send(bank('82.00', '533712345602'))).captured, (await send(upi('82.00', '9:06 AM'))).duplicate], [true, true]);
  check('two rides at the same fare: both kept',
    [(await send(upi('83.00', '9:07 AM'))).captured, (await send(upi('83.00', '7:07 PM'))).captured], [true, true]);
  check('a top-up is not the ride paid from Uber Cash',
    [(await send(uberMail({ total: '84.00' }))).captured, (await send(bank('84.00', '533712345604'))).captured], [true, true]);
  const driverPaid = (rs, to, ref) => bank(rs, ref).replace('UBER INDIA SYSTEMS', to);
  const waiting = (rs) => db.rows.filter((r) => r.amount === rs).map((r) => r.merchant);
  await send(driverPaid('36.00', 'ASHA KUMARI', '533712345605'));
  check('Rapido: the driver was paid, then the receipt: one payment, renamed',
    [(await send(rapidoMail())).duplicate, waiting(36)], [true, ['Rapido']]);
  await send(rapidoMail({ id: 'RD17900000000000002', price: '37' }));
  check('Rapido: receipt, then the bank: one payment',
    [(await send(driverPaid('37.00', 'ASHA KUMARI DAS', '533712345606'))).duplicate, waiting(37)], [true, ['Rapido']]);
  check('someone else paid the same amount that day: kept',
    (await send(driverPaid('37.00', 'TEA STALL', '533712345607'))).captured, true);
  await send(uberMail({ total: '84.00', at: '8:08 AM' }));
  check('the notification says Uber', decrypt(db.pushes.at(-1).body).title, '₹84 · Uber');
}
{
  const res = await capture(new Request(ENDPOINT, { method: 'PUT' }));
  check('other methods: 405', res.status, 405);
}

console.log(fails === 0
  ? '\n✅ All capture checks passed\n'
  : '\n❌ ' + fails + ' problem(s)\n');
process.exit(fails ? 1 : 0);
