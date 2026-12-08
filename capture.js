/* =====================================================================
   Auto-capture — the bank tells the app, the app asks you what it was for

   The expense you forget to log is the one you paid for without thinking:
   a UPI tap at a counter, a card on a website. The bank already sends a
   message for every one of them, so the phone forwards that message to
   netlify/functions/capture.mjs, which reads the amount, the shop and the
   date out of it with plain patterns (no AI, nothing paid) and keeps it as a
   pending row. It sits on the dashboard until you say what it was for.

   Nothing is filed by itself. A bank message says "₹450 to SWIGGY", never
   "lunch with the team, Food, billed" — and the point of the tracker is the
   second half. ✓ on a payment puts it into the Add form — amount and date
   from the bank, the type guessed — where a receipt can be scanned for the
   note before it is saved.

   Three ways in, all through the same function:
     • a phone automation forwarding the SMS (iPhone Shortcuts, MacroDroid)
     • a Google Apps Script forwarding the bank's alert emails
     • sharing a message to the installed app, or pasting one here

   Needs supabase/capture.sql run once. Until then the card never shows and
   the setup window says what to run.

   Loaded before script.js, which calls into it from showDashboard(),
   handleAddExpense() and logout().
   ===================================================================== */

const CAPTURE_URL = '/.netlify/functions/capture';
// How close a hand-logged expense has to be to count as "already logged":
// the same amount, and the bank's date give or take a day — a card payment
// at 11pm often settles on the next day's statement.
const CAPTURE_MATCH_DAYS = 1;

let captureAvailable = false;
let capturedPending = [];
// capture id -> an expense you already logged that looks like it
let captureMatches = {};
// lower-cased merchant -> { note, type } you gave it last time
let captureMemory = new Map();
// Set while the Add form holds a captured payment, so saving the form files it.
let formCaptureId = null;
// Captures being closed right now: kept off the card while the update runs,
// so a saved one does not flash back between the form and the database.
const capturesClosing = new Set();
// The form's date before ✓ moved a payment in, restored by "Not this one".
let formDateBeforeCapture = null;
let captureKey = null;
let captureStatus = null;
// Pending ?capture=<id> from a notification, focused once the list is drawn.
let captureFocusId = null;
// source -> { at, result }: when each forwarder was last heard from.
let captureSeen = {};
let captureSeenLoaded = false;

/* ---------------------------------------------------------------------
   The list on the dashboard
   --------------------------------------------------------------------- */

async function loadCaptured() {
    if (!currentUser) return;
    try {
        const { data, error } = await supabase
            .from('captured_expenses')
            .select('*')
            .eq('user_id', currentUser.id)
            .eq('status', 'pending')
            .order('txn_date', { ascending: false })
            .limit(50);
        if (error) throw error;
        captureAvailable = true;
        capturedPending = data || [];
        await Promise.all([loadCaptureSeen(),
            capturedPending.length ? loadCaptureMemory() : null,
            capturedPending.length ? findCaptureMatches() : null]);
    } catch (error) {
        // No table yet is the normal state until the migration is run.
        captureAvailable = false;
        capturedPending = [];
    }
    renderCaptureInbox();
}

/** What you called each shop last time, so SWIGGY comes back as "Lunch · Food". */
async function loadCaptureMemory() {
    try {
        const { data, error } = await supabase
            .from('captured_expenses')
            .select('merchant, note, type, resolved_at')
            .eq('user_id', currentUser.id)
            .eq('status', 'added')
            .order('resolved_at', { ascending: false })
            .limit(300);
        if (error) throw error;
        captureMemory = new Map();
        (data || []).forEach(row => {
            const key = String(row.merchant || '').trim().toLowerCase();
            if (key && row.note && !captureMemory.has(key)) {
                captureMemory.set(key, { note: row.note, type: row.type || '' });
            }
        });
    } catch (error) {
        captureMemory = new Map();
    }
}

/**
 * An expense you typed in yourself before the bank message was looked at.
 * Same amount, within a day. Offered as "Same one", never assumed: two ₹40
 * chais on one day are two expenses.
 */
async function findCaptureMatches() {
    captureMatches = {};
    await Promise.all(capturedPending.map(async capture => {
        try {
            const { data, error } = await supabase
                .from('expenses')
                .select('id, note, type, amount, date')
                .eq('user_id', currentUser.id)
                .eq('amount', capture.amount)
                .gte('date', addDaysISO(capture.txn_date, -CAPTURE_MATCH_DAYS))
                .lte('date', addDaysISO(capture.txn_date, CAPTURE_MATCH_DAYS))
                .limit(1);
            if (!error && data && data[0]) captureMatches[capture.id] = data[0];
        } catch (error) { /* a missing hint is not worth an error */ }
    }));
}

function captureTypeNames() {
    const select = $('type');
    return select ? Array.prototype.map.call(select.options, o => o.value).filter(Boolean) : [];
}

/**
 * One of your own expense types named in the bank's message: "Instamart" in
 * "Spent Rs 500 on your Swiggy HDFC Credit Card at INSTAMART".
 *
 * Scored, because a message can name two: the shop beats the card it was
 * paid with. A name right before "card", "bank" or "a/c" is the card or the
 * account, not the shop, and never counts — otherwise a Swiggy card would
 * tag every payment as Swiggy.
 */
function captureTypeFromText(capture, types) {
    const merchant = String(capture.merchant || '');
    const text = String(capture.raw_text || '');
    const squash = value => value.toLowerCase().replace(/[^a-z0-9]/g, '');
    const hits = [];
    (types || []).forEach(name => {
        const wanted = squash(name);
        if (wanted.length < 3) return;
        const pattern = new RegExp('(^|[^a-z0-9])' +
            name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*') +
            '(?=$|[^a-z0-9])', 'gi');
        let score = 0;
        let start = -1;
        let end = -1;
        if (merchant && (pattern.test(merchant) || squash(merchant).includes(wanted))) score = 100;
        pattern.lastIndex = 0;
        // Every mention: "on your Swiggy card at SWIGGY" names it twice.
        for (const found of text.matchAll(pattern)) {
            const from = found.index + found[1].length;
            const to = found.index + found[0].length;
            const after = text.slice(to, to + 30);
            const before = text.slice(Math.max(0, from - 14), from);
            const isCard = /^\s*(?:[a-z]+\s+){0,2}(?:bank|credit|debit|card|a\/c|acct|account|wallet)\b/i.test(after);
            if (isCard) continue;
            const here = 10 + (/\b(?:at|to|towards|on|for|merchant|info)[:\s]*$/i.test(before) ? 20 : 0);
            if (here > score || start < 0) {
                score = Math.max(score, here);
                start = from;
                end = to;
            }
        }
        // The longer name, when two tie.
        if (score) hits.push({ name, score: score + wanted.length / 100, start, end });
    });
    // "at Swiggy Instamart": two of your types side by side. The second is
    // the more specific one, so it inherits the first one's standing.
    hits.forEach(a => hits.forEach(b => {
        if (a !== b && a.end > -1 && b.start > a.end - 1 && b.start - a.end <= 2) {
            b.score = Math.max(b.score, a.score + 1);
        }
    }));
    hits.sort((a, b) => b.score - a.score);
    return hits.length ? hits[0].name : '';
}

/**
 * The best guess at what a capture is. What you called this shop last time
 * first, then one of your types named in the message, then what your past
 * notes suggest.
 */
function captureGuess(capture) {
    const merchant = String(capture.merchant || '').trim();
    const remembered = merchant ? captureMemory.get(merchant.toLowerCase()) : null;
    if (remembered) return { note: remembered.note, type: remembered.type };
    const named = captureTypeFromText(capture, captureTypeNames());
    if (named) return { note: '', type: named };
    const type = merchant ? (typeFromHistory(merchant) || inferType(merchant)) : '';
    return { note: '', type };
}

function captureTitle(capture) {
    return capture.merchant ? String(capture.merchant) : 'Payment';
}

function renderCaptureInbox() {
    const card = $('capture-inbox');
    const list = $('capture-inbox-list');
    if (!card || !list) return;

    // The one in the Add form has moved there: listing it here as well reads
    // as "still to do". "Not this one" on the form brings it back.
    const waiting = capturedPending.filter(row => String(row.id) !== String(formCaptureId) &&
        !capturesClosing.has(String(row.id)));

    if (!captureAvailable || !waiting.length) {
        card.style.display = 'none';
        list.innerHTML = '';
        return;
    }

    card.style.display = 'block';
    const count = waiting.length;
    setText('capture-inbox-title', count === 1 ? '1 payment to file' : count + ' payments to file');
    const last = captureLastHeard();
    setText('capture-inbox-sub', 'Picked up from your bank\'s messages. Tap ✓ to finish one in the form' +
        (last ? ' · auto-capture working, last message ' + captureAgo(last.at) + ' (' + captureSourceName(last.source) + ')' : '') +
        '.');

    const types = captureTypeNames();
    const tracking = trackingBilling();
    const billedDefault = tracking && settings.defaultBilled === true;

    list.innerHTML = waiting.map(capture => {
        const id = attr(capture.id);
        const guess = captureGuess(capture);
        const match = captureMatches[capture.id];
        const meta = [formatDate(capture.txn_date)];
        if (capture.account) meta.push(capture.account);
        if (capture.source === 'test') meta.push('test');

        const options = '<option value="">Type…</option>' + types.map(name =>
            `<option value="${attr(name)}"${name === guess.type ? ' selected' : ''}>${esc(name)}</option>`
        ).join('');

        return `<div class="capture-item" id="capture-item-${id}" data-capture="${id}">
            <div class="capture-item-top">
                <div class="capture-item-what">
                    <div class="capture-item-merchant">${esc(captureTitle(capture))}</div>
                    <div class="capture-item-meta">${esc(meta.join(' · '))}</div>
                </div>
                <div class="capture-item-amount">${esc(money(capture.amount))}</div>
            </div>
            ${match ? `<div class="capture-item-match">
                <span>Already logged? “${esc(match.note || match.type)}” ${esc(money(match.amount))} on ${esc(formatDate(match.date))}</span>
                <button type="button" class="btn btn-small btn-secondary"
                    onclick="linkCapture('${id}', '${attr(match.id)}')">Same one</button>
            </div>` : ''}
            ${capture.raw_text ? `<details class="capture-raw"><summary>The message</summary>
                <div class="capture-raw-text">${esc(capture.raw_text)}</div></details>` : ''}
            <div class="capture-item-form">
                <input type="text" class="capture-note" value="${attr(guess.note)}"
                    placeholder="What was it for? (optional)" maxlength="${MAX_NOTE_LENGTH}" list="note-suggestions"
                    autocomplete="off" aria-label="What was ${attr(money(capture.amount))} at ${attr(captureTitle(capture))} for?" />
                <select class="capture-type" aria-label="Type"${guess.type ? ' data-guessed="yes"' : ''}>${options}</select>
                ${tracking ? `<label class="capture-billed"><input type="checkbox" class="capture-billed-input"${billedDefault ? ' checked' : ''} /> Billed</label>` : ''}
                <div class="capture-item-actions">
                    <button type="button" class="icon-btn tone-green" title="Put it in the Add form"
                        aria-label="Put it in the Add form" onclick="captureToForm('${id}')">
                        <svg class="icon"><use href="#i-check" /></svg>
                    </button>
                    <button type="button" class="icon-btn tone-red" title="Not an expense (a transfer, say)"
                        aria-label="Not an expense" onclick="dismissCapture('${id}')">
                        <svg class="icon"><use href="#i-close" /></svg>
                    </button>
                </div>
            </div>
        </div>`;
    }).join('');

    wireCaptureInbox();

    if (captureFocusId) {
        const target = document.getElementById('capture-item-' + captureFocusId);
        captureFocusId = null;
        if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            target.classList.add('card-flash');
            setTimeout(() => {
                target.classList.remove('card-flash');
                const note = target.querySelector('.capture-note');
                if (note) note.focus({ preventScroll: true });
            }, 400);
        }
    }
}

let captureInboxWired = false;
function wireCaptureInbox() {
    if (captureInboxWired) return;
    const list = $('capture-inbox-list');
    if (!list) return;
    captureInboxWired = true;

    // The type follows the note, as on the Add form, until you pick one.
    list.addEventListener('input', debounce(event => {
        if (!event.target.classList.contains('capture-note')) return;
        const item = event.target.closest('.capture-item');
        const select = item && item.querySelector('.capture-type');
        if (!select || select.dataset.chosen === 'yes') return;
        const note = event.target.value.trim();
        const known = quickAddModel.noteIndex && quickAddModel.noteIndex.get(note.toLowerCase());
        const guess = note ? ((known && known.type) || typeFromHistory(note) || inferType(note)) : '';
        if (guess && Array.prototype.some.call(select.options, o => o.value === guess)) select.value = guess;
    }, 200));

    list.addEventListener('change', event => {
        if (event.target.classList.contains('capture-type')) {
            event.target.dataset.chosen = event.target.value ? 'yes' : '';
        }
    });

    list.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || !event.target.classList.contains('capture-note')) return;
        event.preventDefault();
        const item = event.target.closest('.capture-item');
        if (item) captureToForm(item.dataset.capture);
    });
}

function findCapture(id) {
    return capturedPending.find(row => String(row.id) === String(id)) || null;
}

function captureItemValues(id) {
    const item = document.getElementById('capture-item-' + id);
    if (!item) return null;
    const billedInput = item.querySelector('.capture-billed-input');
    return {
        item,
        note: item.querySelector('.capture-note').value.trim(),
        type: item.querySelector('.capture-type').value,
        billed: trackingBilling() && !!(billedInput && billedInput.checked)
    };
}

/**
 * Close a capture as filed. `expenseId` is null when the expense went into
 * the offline queue and has no server id yet.
 */
async function markCaptureAdded(id, expenseId, fields) {
    const capture = findCapture(id);
    capturesClosing.add(String(id));
    try {
        const { error } = await supabase
            .from('captured_expenses')
            .update({
                status: 'added',
                expense_id: expenseId,
                note: fields && fields.note ? fields.note : null,
                type: fields && fields.type ? fields.type : null,
                resolved_at: new Date().toISOString()
            })
            .eq('id', id)
            .eq('user_id', currentUser.id);
        if (error) throw error;
    } catch (error) {
        // The expense is saved; only the reminder failed to clear. Say so,
        // or it will look like the payment needs filing twice.
        console.error('Could not close the capture:', error);
        capturesClosing.delete(String(id));
        renderCaptureInbox();
        showNotification('Saved, but the payment is still listed — dismiss it by hand', 'warning');
        return;
    }
    capturesClosing.delete(String(id));
    if (capture && capture.merchant && fields && fields.note) {
        captureMemory.set(String(capture.merchant).trim().toLowerCase(),
            { note: fields.note, type: fields.type || '' });
    }
    capturedPending = capturedPending.filter(row => String(row.id) !== String(id));
    delete captureMatches[id];
    renderCaptureInbox();
}

/** It is the expense you already typed in: link them, add nothing. */
async function linkCapture(id, expenseId) {
    const match = captureMatches[id];
    await markCaptureAdded(id, expenseId, match ? { note: match.note, type: match.type } : null);
    showNotification('Matched to what you already logged', 'success', 2600);
}

/**
 * ✓: into the Add form. Amount and date from the bank, the note and type
 * from the row. The note can be left empty here: Scan receipt on the form
 * writes it from the order's items, and keeps the bank's amount.
 */
function captureToForm(id) {
    const capture = findCapture(id);
    if (!capture) return;
    const values = captureItemValues(id) || {};
    // Only the first one: ✓ on a second payment replaces the first, and the
    // date to go back to is still the one from before either.
    if (formCaptureId == null) formDateBeforeCapture = $('date').value;
    fillExpenseForm({
        note: values.note || '',
        type: values.type || '',
        amount: Number(capture.amount),
        date: capture.txn_date,
        billed: values.billed
    });
    setFormCapture(capture);
    flashAddExpenseCard();
    focusAddExpense();
    showNotification('In the form — add a note or scan the receipt, then press Add Expense', 'info', 4000);
}

/**
 * The Add form now files this payment when saved. Said out loud on the form,
 * with a way out: otherwise abandoning it and typing something else would
 * quietly close the payment against the wrong expense.
 */
function setFormCapture(capture) {
    formCaptureId = capture.id;
    setText('form-capture-text', 'Filing the ' + money(capture.amount) +
        (capture.merchant ? ' payment at ' + capture.merchant : ' payment') +
        ' from ' + formatDate(capture.txn_date));
    show('form-capture-banner', true, 'flex');
    renderCaptureInbox();
}

/**
 * "Not this one" on the form: the payment goes back on the card, and the
 * card is brought into view — it sits above the form, off screen, so
 * without this it looks as if the payment vanished.
 */
function releaseFormCapture() {
    const id = formCaptureId;
    if (id == null) return;
    const before = formDateBeforeCapture;
    clearFormCapture();
    // Everything ✓ put in the form goes too, or saving it next would log
    // the payment you just said this was not.
    $('expense-form').reset();
    $('date').value = before || todayISO();
    $('type').value = '';
    $('type').dataset.chosen = '';
    resetBillingToggle();
    updateDateDisplay();
    renderAmountChips();
    const item = document.getElementById('capture-item-' + id);
    if (!item) return;
    item.scrollIntoView({ behavior: 'smooth', block: 'center' });
    item.classList.add('card-flash');
    setTimeout(() => item.classList.remove('card-flash'), 1200);
    showNotification('Back in payments to file', 'info', 2400);
}

function clearFormCapture() {
    if (formCaptureId == null) return;
    formDateBeforeCapture = null;
    formCaptureId = null;
    show('form-capture-banner', false);
    renderCaptureInbox();
}

async function setCaptureStatus(id, status) {
    const { error } = await supabase
        .from('captured_expenses')
        .update({ status, resolved_at: status === 'pending' ? null : new Date().toISOString() })
        .eq('id', id)
        .eq('user_id', currentUser.id);
    if (error) throw error;
}

async function dismissCapture(id) {
    const capture = findCapture(id);
    if (!capture) return;
    try {
        await setCaptureStatus(id, 'dismissed');
    } catch (error) {
        showNotification('Could not dismiss it: ' + error.message, 'error');
        return;
    }
    capturedPending = capturedPending.filter(row => String(row.id) !== String(id));
    if (String(formCaptureId) === String(id)) clearFormCapture();
    renderCaptureInbox();
    showNotification('Dismissed ' + money(capture.amount) + ' · ' + captureTitle(capture), 'success', 5000, {
        label: 'Undo',
        onClick: async () => {
            try {
                await setCaptureStatus(id, 'pending');
                await loadCaptured();
            } catch (error) {
                showNotification('Could not bring it back: ' + error.message, 'error');
            }
        }
    });
}

/* ---------------------------------------------------------------------
   Is it working? — when each forwarder was last heard from

   The capture function writes capture_keys.last_seen = { sms: { at,
   result }, … } on every message, captured or not (an OTP still proves the
   phone is forwarding). Payments captured before that column existed are
   counted too, from captured_expenses.created_at.
   --------------------------------------------------------------------- */

const CAPTURE_SOURCES = {
    sms: 'SMS', email: 'Gmail', share: 'Shared to the app', paste: 'Pasted here',
    test: 'Test sample', api: 'Other'
};
// Forwarders that run by themselves. A pasted or sample message proves the
// site works, not that anything is forwarding.
const CAPTURE_AUTOMATIC = ['sms', 'email', 'api'];

function captureSourceName(source) {
    return CAPTURE_SOURCES[source] || source;
}

async function loadCaptureSeen() {
    if (!currentUser) return;
    const seen = {};
    const note = (source, at, result) => {
        if (!source || !at) return;
        if (!seen[source] || new Date(at) > new Date(seen[source].at)) seen[source] = { at, result: result || '' };
    };
    try {
        const [keys, rows] = await Promise.all([
            supabase.from('capture_keys').select('*').eq('user_id', currentUser.id).maybeSingle(),
            supabase.from('captured_expenses').select('source, created_at')
                .eq('user_id', currentUser.id).order('created_at', { ascending: false }).limit(200)
        ]);
        ((rows && rows.data) || []).forEach(row => note(row.source, row.created_at, 'captured'));
        const lastSeen = keys && keys.data && keys.data.last_seen;
        if (lastSeen && typeof lastSeen === 'object') {
            Object.keys(lastSeen).forEach(source => {
                const entry = lastSeen[source] || {};
                note(source, entry.at, entry.result);
            });
        }
        captureSeen = seen;
        captureSeenLoaded = true;
    } catch (error) { /* the panel says "not heard from yet" */ }
}

/** The most recent message from a forwarder that runs by itself. */
function captureLastHeard() {
    let last = null;
    CAPTURE_AUTOMATIC.forEach(source => {
        const entry = captureSeen[source];
        if (entry && (!last || new Date(entry.at) > new Date(last.at))) last = Object.assign({ source }, entry);
    });
    return last;
}

function captureAgo(iso) {
    const then = new Date(iso);
    const minutes = Math.round((Date.now() - then.getTime()) / 60000);
    if (!isFinite(minutes)) return '';
    if (minutes < 2) return 'just now';
    if (minutes < 60) return minutes + ' min ago';
    if (minutes < 24 * 60) return Math.round(minutes / 60) + ' h ago';
    const day = then.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    return day === addDaysISO(todayISO(), -1) ? 'yesterday' : 'on ' + formatDate(day);
}

function captureResultText(result) {
    const text = String(result || '');
    if (text === 'captured') return 'payment captured';
    if (text === 'duplicate') return 'already had it';
    if (text === 'test ping') return 'connection test';
    if (/^ignored: /.test(text)) return 'not a payment (' + text.slice(9) + ')';
    return text;
}

const CAPTURE_NEVER_HINT = {
    sms: 'Not yet. Set up the iPhone Shortcut or MacroDroid below — the next bank SMS then shows here.',
    email: 'Not yet. In the Gmail script, run testConnection once — it shows here without adding anything.'
};

function renderCaptureHealth() {
    const box = $('capture-health');
    if (!box) return;
    const last = captureLastHeard();
    const sources = Object.keys(CAPTURE_SOURCES).filter(source =>
        captureSeen[source] || source === 'sms' || source === 'email');
    const rows = sources.map(source => {
        const entry = captureSeen[source];
        const when = entry ? captureAgo(entry.at) + (entry.result ? ' · ' + captureResultText(entry.result) : '')
            : (CAPTURE_NEVER_HINT[source] || 'Never');
        return `<div class="capture-health-row${entry ? ' is-seen' : ''}">
            <span class="capture-health-mark" aria-hidden="true">${entry ? '✓' : '–'}</span>
            <span class="capture-health-source">${esc(captureSourceName(source))}</span>
            <span class="capture-health-when">${esc(when)}</span>
        </div>`;
    }).join('');
    box.className = 'capture-health ' + (last ? 'is-working' : 'is-waiting');
    box.innerHTML = `<div class="capture-health-head">${last
        ? '✓ Auto-capture is working — last message ' + esc(captureAgo(last.at)) + ' from ' + esc(captureSourceName(last.source))
        : 'Waiting for the first message from your phone or Gmail'}</div>${rows}`;
    // Once something forwards by itself, the address and key are only needed
    // for another device: tucked away, not the first thing on the screen.
    const connect = $('capture-connect');
    if (connect) connect.open = !last;
}

/* ---------------------------------------------------------------------
   The capture key — what a phone or a script proves itself with
   --------------------------------------------------------------------- */

function newCaptureKey() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    let text = '';
    bytes.forEach(b => { text += String.fromCharCode(b); });
    return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The key, made on first use. Resolves to null when the migration is missing. */
async function ensureCaptureKey() {
    if (captureKey) return captureKey;
    const { data, error } = await supabase
        .from('capture_keys')
        .select('key')
        .eq('user_id', currentUser.id)
        .maybeSingle();
    if (error) return null;
    if (data && data.key) {
        captureKey = data.key;
        return captureKey;
    }
    const key = newCaptureKey();
    const { error: insertError } = await supabase
        .from('capture_keys')
        .upsert([{ user_id: currentUser.id, key }], { onConflict: 'user_id' });
    if (insertError) return null;
    captureKey = key;
    return captureKey;
}

async function rotateCaptureKey() {
    if (!confirm('Make a new key?\n\nThe old one stops working at once, so every phone ' +
        'automation and script using it has to be given the new one.')) return;
    const key = newCaptureKey();
    const { error } = await supabase
        .from('capture_keys')
        .upsert([{ user_id: currentUser.id, key, created_at: new Date().toISOString() }],
            { onConflict: 'user_id' });
    if (error) {
        showAlert('capture-alert', 'Could not make a new key: ' + error.message, 'error');
        return;
    }
    captureKey = key;
    renderCaptureSetup();
    showAlert('capture-alert', 'New key made. Update your shortcut or script with it.', 'success');
}

/** GET on the function: is it deployed, and is it set up. */
async function fetchCaptureStatus() {
    try {
        const response = await fetch(CAPTURE_URL, { method: 'GET' });
        if (!response.ok) return { deployed: false };
        const body = await response.json();
        return { deployed: true, ready: !!body.ready, push: !!body.push, pushKey: body.pushKey || null };
    } catch (error) {
        return { deployed: false };
    }
}

/**
 * Send one message through the same door a phone uses. Used for a pasted
 * message, a shared one, and the sample.
 */
async function sendToCapture(text, source) {
    const key = await ensureCaptureKey();
    if (!key) return { ok: false, message: 'Auto-capture is not set up yet — run supabase/capture.sql first.' };

    let response;
    try {
        response = await fetch(CAPTURE_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
            body: JSON.stringify({ text, source })
        });
    } catch (error) {
        return { ok: false, message: 'Could not reach the capture service. Check your connection.' };
    }
    const body = await response.json().catch(() => ({}));

    if (response.status === 404) {
        return { ok: false, message: 'The capture function is not deployed on this site yet.' };
    }
    if (!response.ok) {
        return { ok: false, message: body.error || ('The capture service answered ' + response.status) };
    }
    if (body.captured) {
        return {
            ok: true, captured: true, id: body.id,
            message: 'Captured ' + money(body.amount) + (body.merchant ? ' · ' + body.merchant : '') +
                ' on ' + formatDate(body.date) +
                (body.pushed ? ' — and a notification went to ' + body.pushed +
                    (body.pushed === 1 ? ' device' : ' devices') : '')
        };
    }
    return {
        ok: true, captured: false,
        message: body.duplicate ? 'Already captured — that message came in before.'
            : 'Not captured: ' + (body.reason || 'it does not look like a payment') + '.'
    };
}

/* ---------------------------------------------------------------------
   The setup window
   --------------------------------------------------------------------- */

async function showCaptureModal() {
    openModal('capture-modal');
    $('capture-alert').innerHTML = '';
    show('capture-setup-missing', false);
    show('capture-setup-body', false);
    setText('capture-setup-loading', 'Checking…');
    show('capture-setup-loading', true, 'block');

    const [key, status] = await Promise.all([ensureCaptureKey(), fetchCaptureStatus(), loadCaptureSeen()]);
    captureStatus = status;
    show('capture-setup-loading', false);

    if (!key) {
        show('capture-setup-missing', true, 'block');
        return;
    }
    show('capture-setup-body', true, 'block');
    renderCaptureSetup();
    renderCaptureHealth();
}

function closeCaptureModal() {
    closeModal('capture-modal');
}

function renderCaptureSetup() {
    $('capture-url').value = window.location.origin + CAPTURE_URL;
    $('capture-key').value = captureKey || '';

    const status = captureStatus || {};
    let note = '';
    if (!status.deployed) {
        note = 'The capture function is not reachable from here. It runs on Netlify: deploy the ' +
            'site there (a local python server has no functions).';
    } else if (!status.ready) {
        // Named loosely on purpose: this file is shipped to every browser, and
        // tests/audit.js rightly fails any client file naming that key.
        note = 'Netlify is missing the Supabase service key (see .env.example), so messages ' +
            'cannot be stored yet.';
    }
    // Not showAlert: that fades after six seconds, and this stays true until
    // somebody fixes the deploy.
    setText('capture-config-note', note);
    show('capture-config-note', !!note, 'block');
    renderCapturePush();
}

function copyCaptureField(id) {
    const field = $(id);
    if (!field) return;
    const done = () => showNotification('Copied', 'success', 1600);
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(field.value).then(done, () => {
            field.select();
            showNotification('Copy failed — the text is selected, copy it by hand', 'error');
        });
    } else {
        field.select();
        showNotification('Select and copy it by hand', 'warning');
    }
}

async function captureFromPaste() {
    const box = $('capture-test-text');
    const text = box.value.trim();
    if (!text) {
        box.focus();
        return;
    }
    const button = $('capture-test-btn');
    button.disabled = true;
    const result = await sendToCapture(text, 'paste');
    button.disabled = false;
    showAlert('capture-alert', result.message, result.ok && result.captured ? 'success' : result.ok ? 'info' : 'error');
    if (result.captured) {
        box.value = '';
        await loadCaptured();
    }
    await loadCaptureSeen();
    renderCaptureHealth();
}

/** A made-up ₹1 payment with a fresh reference, so it is never a duplicate. */
async function sendCaptureSample() {
    const ref = String(Date.now()).slice(-12);
    const { year, month, day } = todayParts();
    const text = 'Sent Rs.1.00\nFrom HDFC Bank A/C *0000\nTo TEST SHOP\nOn ' +
        pad2(day) + '/' + pad2(month) + '/' + String(year).slice(-2) +
        '\nRef ' + ref + '\nThis is a test from Expense Tracker';
    const button = $('capture-sample-btn');
    button.disabled = true;
    const result = await sendToCapture(text, 'test');
    button.disabled = false;
    showAlert('capture-alert', result.message, result.ok && result.captured ? 'success' : result.ok ? 'info' : 'error');
    if (result.captured) await loadCaptured();
    await loadCaptureSeen();
    renderCaptureHealth();
}

/** A message shared to the installed app (Android's share sheet). */
async function captureSharedText(text) {
    const result = await sendToCapture(String(text || '').slice(0, 5000), 'share');
    showNotification(result.message, result.ok && result.captured ? 'success' : result.ok ? 'info' : 'error', 5000);
    if (result.captured) {
        captureFocusId = result.id;
        await loadCaptured();
    }
}

/* ---------------------------------------------------------------------
   Phone notifications (Web Push)

   "₹450 · SWIGGY — what was it for?" on the lock screen the moment the
   bank's message is forwarded. Per device. Works on Android Chrome, desktop
   browsers, and iPhone on iOS 16.4+ only once the app is on the Home Screen
   and opened from there — Safari in a tab cannot receive push at all.
   --------------------------------------------------------------------- */

function pushSupported() {
    return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function pushIsIOSBrowserTab() {
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
        window.navigator.standalone === true;
    return isIOS && !standalone;
}

function base64UrlBytes(b64) {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
}

async function pushRegistration() {
    if (!pushSupported()) return null;
    // getRegistration, not .ready: .ready never settles where the worker did
    // not register (plain http), and the switch would hang.
    return navigator.serviceWorker.getRegistration();
}

async function pushSubscription() {
    const registration = await pushRegistration();
    return registration ? registration.pushManager.getSubscription() : null;
}

// 'on' | 'off' | 'denied' | 'ios-install' | 'unsupported' | 'unconfigured'
async function pushState() {
    if (pushIsIOSBrowserTab()) return 'ios-install';
    if (!pushSupported()) return 'unsupported';
    if (captureStatus && captureStatus.deployed && !captureStatus.push) return 'unconfigured';
    if (Notification.permission === 'denied') return 'denied';
    try {
        return (await pushSubscription()) ? 'on' : 'off';
    } catch (error) {
        return 'off';
    }
}

const PUSH_STATE_TEXT = {
    on: 'On for this device — a notification for every payment captured.',
    off: 'Off on this device.',
    denied: 'Blocked — allow notifications for this site in your browser or phone settings.',
    'ios-install': 'On iPhone, add this app to your Home Screen first (Share → Add to Home Screen) and open it from there.',
    unsupported: 'This browser cannot receive notifications.',
    unconfigured: 'Not set up on this site yet: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are missing in Netlify.'
};

async function renderCapturePush() {
    const toggle = $('capture-push-switch');
    if (!toggle) return;
    const state = await pushState();
    const on = state === 'on';
    toggle.classList.toggle('on', on);
    toggle.setAttribute('aria-checked', String(on));
    toggle.disabled = state === 'ios-install' || state === 'unsupported' || state === 'unconfigured';
    setText('capture-push-desc', PUSH_STATE_TEXT[state]);
}

async function savePushSubscription(subscription) {
    const json = subscription.toJSON();
    const { error } = await supabase.rpc('save_push_subscription', {
        p_endpoint: json.endpoint, p_p256dh: json.keys.p256dh,
        p_auth: json.keys.auth, p_ua: navigator.userAgent
    });
    if (error) throw new Error(error.message);
}

async function enableCapturePush() {
    const status = captureStatus && captureStatus.deployed ? captureStatus : await fetchCaptureStatus();
    if (!status.pushKey) throw new Error('Notifications are not set up on this site yet');

    // Must run from a tap: iOS only shows the permission sheet for one.
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
        throw new Error(permission === 'denied'
            ? 'Notifications are blocked — allow them in your settings'
            : 'Permission was not given');
    }

    const registration = await pushRegistration();
    if (!registration) throw new Error('The app is still installing — try again in a moment');

    const wanted = base64UrlBytes(status.pushKey);
    let subscription = await registration.pushManager.getSubscription();
    // A subscription made under a different server key cannot be reused, and
    // subscribe() will not replace it — drop it first.
    if (subscription && subscription.options && subscription.options.applicationServerKey) {
        const had = new Uint8Array(subscription.options.applicationServerKey);
        if (had.length !== wanted.length || had.some((b, i) => b !== wanted[i])) {
            await subscription.unsubscribe();
            subscription = null;
        }
    }
    if (!subscription) {
        subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true, applicationServerKey: wanted
        });
    }
    await savePushSubscription(subscription);
}

async function disableCapturePush() {
    const subscription = await pushSubscription();
    if (!subscription) return;
    await supabase.rpc('remove_push_subscription', { p_endpoint: subscription.endpoint });
    await subscription.unsubscribe();
}

async function toggleCapturePush() {
    const toggle = $('capture-push-switch');
    const turnOn = !toggle.classList.contains('on');
    toggle.disabled = true;
    try {
        if (turnOn) await enableCapturePush(); else await disableCapturePush();
        showNotification(turnOn ? 'Notifications on for this device' : 'Notifications off', 'success');
    } catch (error) {
        showNotification(error.message || 'Could not change that', 'error');
    }
    toggle.disabled = false;
    renderCapturePush();
}

/** On sign-in: make sure this device's subscription belongs to whoever is signed in now. */
async function syncCapturePush() {
    try {
        const subscription = await pushSubscription();
        if (subscription && currentUser) await savePushSubscription(subscription);
    } catch (error) { /* the switch shows the truth when it is next opened */ }
}

/** Before signing out: this device stops getting the last person's notifications. */
async function forgetCapturePush() {
    try { await disableCapturePush(); } catch (error) { /* never block a sign-out */ }
}

/* ---------------------------------------------------------------------
   Arriving from a notification or the share sheet
   --------------------------------------------------------------------- */

/**
 * Reads ?capture=<id> (a notification was tapped) and ?share_text= (a message
 * was shared to the app). Called by showDashboard before it clears the URL.
 */
function readCaptureParams(params) {
    const id = params.get('capture');
    if (id && /^\d+$/.test(id)) captureFocusId = id;
    const shared = [params.get('share_title'), params.get('share_text')]
        .filter(Boolean).join('\n').trim();
    return shared || null;
}
