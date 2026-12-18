/* =====================================================================
   Help — what the app does, how to use it, and (for an admin) what the
   deployment itself still needs

   The how-to is static markup in index.html: it is read, not computed. The
   one live part is the admin's "Site setup" list, which asks the database
   and the Netlify functions what is actually there, because "did I run that
   migration?" is a question the README cannot answer.

   Loaded before script.js so MODAL_CLOSERS can name closeHelpModal.
   ===================================================================== */

function showHelpModal() {
    const admin = typeof isAdminUser !== 'undefined' && isAdminUser;
    show('help-setup', admin, 'block');
    show('help-toc-setup', admin, 'inline-flex');
    openModal('help-modal');
    if (admin) runSetupChecks();
}

function closeHelpModal() {
    closeModal('help-modal');
}

/** Open one topic and bring it into view inside the window. */
function helpJump(id) {
    const section = $(id);
    if (!section) return;
    section.open = true;
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** From a sentence in Help straight to the thing it describes. */
function helpGo(target) {
    closeHelpModal();
    if (target === 'budget') setBudget();
    else if (target === 'capture') showCaptureModal();
    else if (target === 'import') showImportExpenses();
}

/* ---------------------------------------------------------------------
   Site setup — checked live, for an admin
   --------------------------------------------------------------------- */

async function setupTableExists(table, column) {
    try {
        const { error } = await supabase.from(table).select(column || '*').limit(1);
        return !error;
    } catch (error) {
        return false;
    }
}

async function setupFunctionStatus(url) {
    try {
        const response = await fetch(url, { method: 'GET' });
        if (!response.ok) return null;
        return await response.json();
    } catch (error) {
        return null;
    }
}

/*
 * Each check resolves to true (there), false (missing) or null (cannot tell
 * from here — a function that is not reachable, as on a local python server).
 * `fix` is what to run; it is shown only when the check fails.
 */
const SETUP_CHECKS = [
    {
        label: 'Recurring expenses',
        test: () => setupTableExists('recurring_expenses'),
        fix: 'Open Recurring Expenses from the menu and copy the SQL it shows, then run it with ' +
            './scripts/db query "<the SQL>" — or paste it into the Supabase SQL editor.'
    },
    {
        label: 'Settings follow you between devices',
        test: () => setupTableExists('user_profiles', 'settings'),
        fix: './scripts/db query "alter table user_profiles add column if not exists settings ' +
            'jsonb not null default \'{}\'::jsonb; grant insert (settings), update (settings) ' +
            'on user_profiles to authenticated"'
    },
    {
        label: 'Auto-capture tables',
        test: async () => (await setupTableExists('captured_expenses')) &&
            (await setupTableExists('capture_keys')),
        fix: './scripts/db apply capture'
    },
    {
        label: 'Phone notification devices table',
        test: () => setupTableExists('push_subscriptions'),
        fix: './scripts/db apply capture'
    },
    {
        label: 'Capture function can store messages',
        test: async () => {
            const status = await setupFunctionStatus(CAPTURE_URL);
            return status ? !!status.ready : null;
        },
        fix: 'Set SUPABASE_URL and the Supabase service key in Netlify ' +
            '(netlify env:set … --secret), then redeploy.',
        unknown: 'Not reachable from here. It runs on Netlify, not on a local server.'
    },
    {
        label: 'Phone notifications',
        test: async () => {
            const status = await setupFunctionStatus(CAPTURE_URL);
            return status ? !!status.push : null;
        },
        fix: 'node scripts/vapid-keys.mjs, then netlify env:set VAPID_PUBLIC_KEY <public> and ' +
            'netlify env:set VAPID_PRIVATE_KEY <private> --secret, then redeploy. Generate the pair ' +
            'once: a new pair switches off every device already on.',
        unknown: 'Not reachable from here. It runs on Netlify, not on a local server.'
    },
    {
        label: 'Receipt scanner',
        test: async () => {
            const status = await setupFunctionStatus('/.netlify/functions/scan');
            return status ? !!status.ready : null;
        },
        fix: 'Set at least one reader key in Netlify — GEMINI_API_KEY is free at ' +
            'aistudio.google.com/apikey, and OCR_SPACE_API_KEY (ocr.space) is the free fallback — ' +
            'and SUPABASE_URL, which it checks every caller\'s sign-in against, then redeploy.',
        unknown: 'Not reachable from here. It runs on Netlify, not on a local server.'
    }
];

async function runSetupChecks() {
    const box = $('help-setup-checks');
    if (!box) return;
    box.innerHTML = SETUP_CHECKS.map(check =>
        `<div class="setup-check is-pending"><span class="setup-mark" aria-hidden="true">…</span>
            <div class="setup-body"><div class="setup-label">${esc(check.label)}</div></div></div>`
    ).join('');

    const results = await Promise.all(SETUP_CHECKS.map(check =>
        Promise.resolve().then(check.test).catch(() => false)));

    box.innerHTML = SETUP_CHECKS.map((check, i) => {
        const result = results[i];
        const state = result === true ? 'ok' : result === false ? 'missing' : 'unknown';
        const mark = state === 'ok' ? '✓' : state === 'missing' ? '✕' : '?';
        const detail = state === 'missing' ? `<code class="setup-fix">${esc(check.fix)}</code>`
            : state === 'unknown' ? `<div class="setup-hint">${esc(check.unknown || '')}</div>` : '';
        return `<div class="setup-check is-${state}">
            <span class="setup-mark" aria-label="${state === 'ok' ? 'Done' : state === 'missing' ? 'Missing' : 'Unknown'}">${mark}</span>
            <div class="setup-body"><div class="setup-label">${esc(check.label)}</div>${detail}</div>
        </div>`;
    }).join('');
}
