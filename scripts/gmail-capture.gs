/**
 * Auto-capture from Gmail — forwards bank alerts and Uber and Rapido receipts to
 * the expense tracker.
 *
 * Runs in your own Google account on Google's servers, free, every ten
 * minutes. It reads only the emails QUERY matches, sends each one's text to
 * the tracker, and labels the thread so it is never sent twice. Nothing is
 * deleted, moved or marked read. The tracker decides what is a payment: an
 * OTP, an offer or a credit that slips through the search is simply ignored
 * there, so a broad QUERY is safe.
 *
 * SETUP — about two minutes, once:
 *
 *   1. Open https://script.google.com, click "New project", delete the
 *      placeholder code, paste this whole file in, and save (Ctrl/Cmd+S).
 *
 *   2. In the tracker, open auto-capture settings and copy your capture URL
 *      and capture key into CAPTURE_URL and CAPTURE_KEY below. Save again.
 *      The key is yours alone — anyone who has it can add pending items to
 *      your inbox (and nothing more). If it leaks, make a new one in the app.
 *
 *   3. Pick "installTrigger" in the function menu at the top and click Run.
 *      Google asks for permission to read your Gmail and to connect to an
 *      external service: allow it. (It warns that the app is unverified,
 *      because you wrote it — Advanced, then "Go to ... (unsafe)".)
 *
 *   4. Pick "testConnection" and click Run. The log should say
 *      "Connected", and the app's auto-capture window then shows Email as
 *      heard from — nothing is added to your list.
 *
 *   5. Pick "captureBankEmails" and click Run once to try it now. View ->
 *      Executions shows what happened to each email. From here on it runs
 *      every ten minutes by itself.
 *
 * More than one Gmail: do the same in each account, with the same address and
 * key. A payment that reaches both is still listed once.
 *
 * To stop it: Triggers (the clock icon on the left), delete the trigger.
 */

// Your tracker's capture endpoint, e.g.
// https://your-site.netlify.app/.netlify/functions/capture
var CAPTURE_URL = 'https://YOUR-SITE.netlify.app/.netlify/functions/capture';

// From the app. Sent as a header, never in the URL.
var CAPTURE_KEY = 'PASTE-YOUR-CAPTURE-KEY-HERE';

// Which emails to look at. Already-sent threads carry LABEL and are skipped.
// Two days back is a safety margin: the trigger runs every ten minutes, so a
// day without internet on Google's side still gets caught up.
// The subject parts find ride receipts, which use none of the banks' words.
var QUERY = 'newer_than:2d -label:expense-captured ' +
  '{debited spent "sent rs" "txn" subject:"trip with uber" subject:"trip with rapido"}';

// Tighter, if your inbox has a lot of noise: only your banks' alert senders.
// Check the exact "From" address on one of your own alerts first.
// var QUERY = 'newer_than:2d -label:expense-captured from:(alerts@hdfcbank.net OR ' +
//   'credit_cards@icicibank.com OR alerts@axisbank.com OR donotreply.sbiatm@alerts.sbi.co.in OR ' +
//   'bankalerts@kotak.com)';

// Created on the first run if it does not exist.
var LABEL = 'expense-captured';

// The tracker refuses anything over 5000 characters, and an alert's useful
// part is always near the top.
var MAX_BODY = 4000;

function captureBankEmails() {
  if (CAPTURE_URL.indexOf('YOUR-SITE') !== -1 || CAPTURE_KEY.indexOf('PASTE-') === 0) {
    throw new Error('Fill in CAPTURE_URL and CAPTURE_KEY at the top of the script first.');
  }
  var label = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
  var threads = GmailApp.search(QUERY, 0, 50);
  // Gmail can group receipts with the same subject, so a new one may bring
  // old messages along. Those are left alone.
  var oldest = Date.now() - 3 * 24 * 60 * 60 * 1000;

  threads.forEach(function (thread) {
    var allSent = true;
    thread.getMessages().forEach(function (message) {
      if (message.getDate().getTime() < oldest) return;
      // Plain text, with the runs of blank lines HTML emails turn into
      // squeezed out, so the cap keeps as much of the alert as possible. Links
      // go too: Uber's are hundreds of characters each.
      var body = message.getPlainBody()
        .replace(/<?https?:\/\/[^\s>]+>?/g, ' ')
        .replace(/[ \t ]+/g, ' ')
        .replace(/\n\s*\n\s*\n+/g, '\n\n')
        .slice(0, MAX_BODY);
      var text = String(message.getSubject() || '').slice(0, 300) + '\n' + body;

      var res = UrlFetchApp.fetch(CAPTURE_URL, {
        method: 'post',
        contentType: 'application/json',
        headers: { Authorization: 'Bearer ' + CAPTURE_KEY },
        payload: JSON.stringify({
          text: text,
          source: 'email',
          // So an alert with no date of its own is filed on the day it
          // arrived, not the day this happened to run.
          receivedAt: message.getDate().toISOString(),
        }),
        muteHttpExceptions: true,
      });

      var code = res.getResponseCode();
      Logger.log(code + ' ' + message.getSubject() + ' -> ' + res.getContentText().slice(0, 200));
      // A 4xx/5xx leaves the thread unlabelled, so the next run tries again.
      // Re-sending one that did get through is harmless: the tracker
      // recognises a duplicate and answers 200 without a second notification.
      if (code < 200 || code >= 300) allSent = false;
    });
    if (allSent) thread.addLabel(label);
  });
}

// A connection test: proves the address and key are right without filing
// anything. The app's auto-capture window shows Email as heard from after it.
function testConnection() {
  var res = UrlFetchApp.fetch(CAPTURE_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + CAPTURE_KEY },
    payload: JSON.stringify({ ping: true, source: 'email' }),
    muteHttpExceptions: true,
  });
  Logger.log(res.getResponseCode() + ' ' + res.getContentText().slice(0, 300));
  if (res.getResponseCode() !== 200) {
    throw new Error('Not connected — check CAPTURE_URL and CAPTURE_KEY (' + res.getResponseCode() + ')');
  }
}

// Run once. Safe to run again: it will not add a second trigger.
function installTrigger() {
  var exists = ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === 'captureBankEmails';
  });
  if (exists) {
    Logger.log('Already installed — captureBankEmails runs every 10 minutes.');
    return;
  }
  ScriptApp.newTrigger('captureBankEmails').timeBased().everyMinutes(10).create();
  Logger.log('Installed — captureBankEmails will run every 10 minutes.');
}
