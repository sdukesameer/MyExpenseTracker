# 💰 Expenses

A personal expense tracker you can install on your phone or desktop. Log a spend in two taps, by voice, or from a receipt screenshot. Forward your bank's payment alerts and each one waits for a note. See where the month is going before it has gone.

**Live:** <https://mypersonalexpensetracker.netlify.app> · installable PWA · works offline · Web Push notifications

**Working on the code?** Start with [HANDOFF.md](HANDOFF.md): where things stand, the rules and the decisions behind them.

## 🆕 What's new in 2.4

- **A new look, built around the piggy bank.** Neutral surfaces in both themes, with the icon's pink as the only accent (maroon in the light theme). Home and Budget show the month as a page of a khata: the total over a double line, one budget bar with a mark for today, and ruled columns.
- **Line icons for categories.** Pick from 39 in *Settings → Categories*. An emoji you chose earlier stays until you change it.
- **Calmer charts.** One accent per chart, and no two categories share a colour until all 12 are used.
- **Easier to read.** Every piece of text has a contrast of at least 4.5 to 1.

The redesign follows [unslop](https://x.com/heydamir) by Damir Sokolovsky (CC BY 4.0).

**2.4.6** — A reminder at 9 pm when captured payments are still waiting, with how
many and the total. Change the time or turn it off in *Settings → Notifications*.

**2.4.5** — Home no longer jumps while it loads, a quick flick opens or closes
a row, and a keyboard reaches a row's visible buttons but not its hidden ones.

**2.4.4** — HDFC RuPay card emails with a masked payee no longer show stray
text as the shop, and a masked Swiggy handle reads as Swiggy.

**2.4.3** — HDFC credit card emails show the right shop, and the SMS and the
email for one card payment are filed once.

**2.4.2** — Names, amounts and buttons fit on the smallest phones; small links
have finger-sized touch areas; chart buttons are named for screen readers; a
first visit no longer reloads itself; and one slow AI reader no longer uses up
the time the others need to read a receipt.

## 🆕 What's new in 2.1

- **Your photo** in *Settings → Profile*. It is cropped and shrunk on your device, then synced with your settings, so there is no storage bucket to set up.
- **Captured payments take fewer taps.** A shop you have filed before gets a one-tap **Save** (with Undo). **Rename the shop** once and the name sticks, and a payment with no shop name can be given one. More bank formats are read correctly: IndusInd SMS and INDIE emails, HDFC and ICICI RuPay cards on UPI, and card bill payments.
- **Auto-capture tells you when it goes quiet.** If SMS stops for 5 days, or Gmail for 7, Home says so.
- **Coming up:** Home shows recurring expenses due in the next 10 days, and suggests a rule for anything you log at the same time every month.
- **Settings fold.** One section is open at a time, and Categories shows your most used first with a search box.
- **Insights on a phone:** nothing overlaps or gets cut off, down to 320px wide.
- **Help's checklist** ticks the category and bank-alert steps once they are done.

## 🆕 What's new in 2.0

2.0 is a ground-up rebuild of the app you use. Your account, your data and every feature carry over unchanged, and nothing needs migrating to keep working.

- **A new app, not a web page.** A new design, dark and light, built for a phone first: a bottom tab bar with a big ＋, bottom sheets instead of pop-ups, swipe a row left to delete or log it again, 44px tap targets everywhere. On a laptop the same app gets a sidebar and two-column layouts.
- **Install it.** *Settings → App & security → Install* (Chrome, Edge, Android). On iPhone: Share → Add to Home Screen. It opens full-screen, works offline from the first visit, and has home-screen shortcuts for **Add expense**, **Scan a receipt** and **Insights**. The app icon shows how many bank payments are waiting for a note.
- **Notifications that come to you.** Besides the payment-captured push from 1.3, a scheduled job can now remind you at the hour you choose (IST) when you have logged nothing that day. It also tells you when a budget alert level is crossed, when a recurring expense falls due, and sends a Sunday summary of your week. See [Notifications](#-notifications).
- **Face ID / fingerprint lock** for the installed app (*Settings → App & security*). It is a convenience lock on that device, not encryption, and *Sign out* always gets you past it.
- **A home screen that answers "how am I doing?"** The month's spend with a budget ring and a comparison with last month *at the same point*. It also shows what is left per day, where the month ends at this pace, and the last 7 days, plus a ranked breakdown by category.
- **Insights, rebuilt.** A category donut you can tap to focus the page, and a running total by day against last month and the budget line. Also 12 months of bars, a daily heatmap, your weekday pattern, a "pace check" against the last six months, top notes and biggest expenses, and an *Explore* panel for any range.
- **Budgets per category.** A monthly limit per category alongside the overall budget, shown on Home and the Budget page.
- **Categories with icons and colours,** plus **rename** (updates every past expense) and **merge**.
- **Activity:** every expense, grouped by day, filterable by range, category, billing and text. All of it is in the URL, so Back and reload keep it. A select mode allows bulk delete, change type and set billed. *Export these* exports the current filter.
- **Search everything** with <kbd>Ctrl</kbd> <kbd>K</kbd> or <kbd>/</kbd>. Keyboard: <kbd>N</kbd> add, <kbd>G</kbd> then <kbd>H</kbd>/<kbd>A</kbd>/<kbd>B</kbd>/<kbd>I</kbd>/<kbd>S</kbd> to jump, <kbd>?</kbd> help.
- **Hide amounts** (the eye icon) blurs every figure, for showing the app to someone.
- **Faster.** The whole ledger is loaded once and every view is computed from it, so filters, charts and search are instant and never disagree.
- **Stricter security.** No CDN scripts at all, so the CSP is `script-src 'self'`, and `connect-src` is only this site and your Supabase origins. The build fails if that policy is loosened or a server-only secret reaches the bundle. Confirmations are in-app dialogs, and a CI workflow runs the lint, the tests, the browser suite, the build and `npm audit` on every push.

The 1.x history (what came in 1.1–1.4) is in the git log and the [1.4.5 README](https://github.com/sdukesameer/myExpenseTracker/blob/013b747/README.md).

## 🏗️ Architecture

```
Browser (installable PWA)                         Netlify                          Supabase
┌───────────────────────────────┐   HTTPS   ┌─────────────────────────┐      ┌──────────────────────┐
│ React 19 + TypeScript (Vite)  │──────────▶│ /.netlify/functions/    │─────▶│ Postgres + RLS       │
│ TanStack Query (one cached    │           │  scan       receipts    │      │ Auth                 │
│  ledger → every view)         │           │  capture    bank alerts │      │                      │
│ Tailwind 4 design system      │           │  admin      auth admin  │      │ expenses, types,     │
│ Service worker: offline shell,│           │  reminders  hourly push │      │ budgets, recurring,  │
│  push, app badge              │           └─────────────────────────┘      │ captured_expenses,   │
│ IndexedDB outbox (offline adds)│──────── supabase-js (publishable key) ───▶│ push_subscriptions…  │
└───────────────────────────────┘                                            └──────────────────────┘
```

| Path | What lives there |
|---|---|
| [`src/lib/`](src/lib) | The core: Supabase client, auth, data hooks (every read and write), IST date maths, money, month status, settings, offline outbox, PWA |
| [`src/components/`](src/components) | The design system (`ui.tsx`), the app shell, the shared expense row |
| [`src/routes/`](src/routes) | Home, Activity, Insights, Budget, Settings, Admin, Help, sign-in |
| [`src/features/`](src/features) | `entry` (add/edit sheets, quick-add parser, voice, scanner) · `insights` (maths + SVG charts + budget alerts) · `activity` (filters, search) · `data` (import, export, backup) · `capture` · `notifications` · `recurring` · `lock` |
| [`netlify/functions/`](netlify/functions) | `scan`, `capture`, `admin`, `reminders` (scheduled) |
| [`netlify/lib/`](netlify/lib) | The bank-alert parser, Web Push, receipt text |
| [`supabase/`](supabase) | Migrations: `admin.sql`, `capture.sql`, `notify.sql` — each safe to re-run |
| [`tests/`](tests) | Server tests, the in-memory Supabase fake, the browser suite |

## 🚀 Getting started

```bash
npm install
npm run dev          # the app + the Netlify functions, on http://localhost:5173, against the real database
npm run dev:lan      # the same, reachable from your phone on the LAN (functions and .env secrets included — trusted networks only)
npm run dev:mock     # the app against an in-memory fake with seeded data, on :5174 — safe to click anything
npm test             # unit tests (vitest) + the server tests
npm run test:e2e     # builds with the fake and drives it in Chrome, under the production CSP
npm run build        # tests, typecheck, build, then the CSP and bundle-secret checks
```

`npm run dev` runs `netlify/functions/*` inside the dev server, reading secrets from `.env` (`cp .env.example .env`). The demo account on the sign-in screen works on both.

> On Windows, run the tests from a shell whose working directory has an upper-case drive letter (`C:\…`). With a lower-case `c:\` (VS Code's default) vitest loads itself twice and reports *"failed to find the current suite"*.

### Deploying (Netlify)

`netlify.toml` does the rest: `npm run build`, publish `dist/`, functions from `netlify/functions/` (`reminders` schedules itself hourly). Pushes to `main` go live through CI: add a Netlify build hook for `main` as the GitHub Actions secret `NETLIFY_BUILD_HOOK`, or remove the `ignore` line from `netlify.toml` to let Netlify build every push itself. Set the environment variables below. Then apply the migrations you want:

```bash
./scripts/db status            # what this database has, and what to run for the rest
./scripts/db apply capture     # auto-capture + push subscriptions
./scripts/db apply notify      # reminders: the settings column + notification_log
./scripts/db apply admin       # the admin panel
```

## 🔔 Notifications

| Notification | When | Needs |
|---|---|---|
| **Payment captured** | A forwarded bank alert is read | `capture.sql`, VAPID keys |
| **Payments waiting** | At your chosen hour (IST), 9 pm unless changed, only if captured payments are still unfiled. Says how many and the total | `capture.sql`, `notify.sql`, VAPID keys |
| **Daily reminder** | At your chosen hour (IST), only if nothing is logged today and no payment is waiting | `notify.sql`, VAPID keys |
| **Budget alert** | Once per level per month, highest level crossed only | the same |
| **Recurring due** | The morning a rule falls due and has not been handled | the same |
| **Weekly summary** | Sunday at your hour | the same |
| In-app budget alert | When you cross a level while the app is open (toast, plus a system notification if allowed) | nothing |

Turn them on in *Settings → Notifications* on each device. The preferences live in `user_profiles.settings.notify`, so they follow you between devices. `netlify/functions/reminders.mjs` runs at five past every hour and acts only for people whose hour it is. It records each push in `notification_log` *before* sending, so a retried run never sends twice. That table has RLS on and no policies, so only the server can read or write it. On iPhone, push needs iOS 16.4+ and the app added to the Home Screen.

## ⚡ Quick entry

Three ways into the same parser, so they cannot disagree with each other.

### Word order carries no meaning

Each part is identified by what it **is**, not by where it sits:

| | |
|---|---|
| **amount** | the first token that reads as a number or a sum, anywhere in the line |
| **type** | the run of words matching one of your types, anywhere in the line |
| **summary** | everything left over, in the order you typed it |

```
450 swiggy               ₹450 · Swiggy · "Swiggy"        addable as it stands
swiggy 450               ₹450 · Swiggy · "Swiggy"        same thing, backwards
office 450 lunch swiggy  ₹450 · Swiggy · "office lunch"  the type is plucked out
dinner 120+80            ₹200 · …      · "dinner"        sums work mid-line too
45 uber                  ₹45  · Travel · "uber"          however you filed the last Ubers
300 personal care soap   ₹300 · Personal Care · "soap"   multi-word types match whole
450 food travel          ₹450 · Food   · "travel"        see below
```

**One word** that names a type becomes the type, and its proper spelling
becomes the summary too — otherwise the entry would fail validation on a blank
description. A word that names no type is just the summary.

**Two words where both name types** — `450 food travel` — is genuinely
ambiguous. The **first** is taken as the type and the rest becomes the
summary, on the grounds that you named the category before describing the
thing. Longer type names win over shorter ones inside them, so a type called
*Personal Care* beats a type called *Care*.

The type is resolved in order of how sure the app can be:

1. **Words that ARE one of your types**, case-insensitive, contiguous, up to
   four of them. No guessing. They are dropped from the note, since
   *"Swiggy · Swiggy"* describes nothing — unless they are all you typed, in
   which case they become the note so the entry passes validation.
2. **A word you have used in a note before**, filed the way you filed it last
   time. This is what makes `45 uber` work.
3. **`inferType()`**, a smoothed guess across every token.

### Speaking it

The mic beside *Add* uses the Web Speech API — free, on-device on iOS, and
absent from some browsers, in which case the button is not rendered at all.

Spoken numbers are their own small problem. `"four fifty"` is how a price is
said out loud and means ₹450; plain word-by-word addition gives 54, which is
wrong by a factor of eight. So a single digit followed straight by a tens word
is read as hundreds, while `"fifty four"` and `"twenty five"` stay ordinary
addition. A currency word ends the number, so *"forty rupees dinner for two"*
does not fold the "two" into the amount.

What is heard goes **into the quick-add box**, not into the database. You see
the parse before it is filed. `npx vitest run src/features/entry` covers the number
parsing.

### The Note field

Typing offers back the notes you have used before. It is a native
`<datalist>`: the browser does the filtering, the keyboard navigation and the
screen-reader announcements, and on a phone it sits above the keyboard rather
than fighting it. Each suggestion is annotated with what it was last filed as
and for how much.

The Type fills itself in from whatever is in Note, in order of certainty:

1. **That exact note before** — same type, and its amount too.
2. **A word from your history** — `cab to the station` goes to Travel because
   the last Cabs did.
3. **The smoothed guess** across every token.
4. **Your most-used type**, when nothing else says anything.

Two rules keep it from being annoying:

- **It only ever fills an empty field.** An amount you have already typed is
  never replaced by a remembered one.
- **A Type you chose yourself wins permanently** — by dropdown, by quick-select
  chip, from quick-add or from the scanner. The guess stops the moment you
  make a decision, and resumes on the next expense.

### The amount field

The chips underneath are drawn from what you have actually spent, weighted so
the note counts for three times the type — *"office lunch"* tells you more
than *"Food"* does. Tap one to **set** the amount. With no history to draw on
they fall back to `+50/+100/+200/+500`.

`120+80+45` has always worked in that field, but `inputmode="decimal"` gives a
keypad with no `+` or `−`, so the calculator was desktop-only. The two keys
beside the field supply them; pressing the second swaps the operator rather
than stacking it.

## 🧾 Receipt scanning

*＋ → **Scan receipt***. Pick one or more screenshots of a
grocery or food order, and the reader turns them into an editable list of
lines. Untick anything you did not want, correct any count or amount, and
press **Use these items** — the kept lines are summed into the amount field
and written into the note as

```
Milk Maid ×2 + Potato ×1 + Handling Fee ×1
```

Nothing is saved by the scanner. It fills the form; you still review it and
press *Add Expense*. There is no image storage on either path.

### The readers

There is **no on-device fallback any more**. Tesseract was removed outright,
not demoted: it reads the ₹ symbol as a digit and loses decimal points, so
₹100.00 becomes ₹10,000. A total wrong by a factor of a hundred, saved without
anyone noticing which reader produced it, is worse than a scanner that admits
it cannot read the receipt today. Removing it deleted 486 lines, a test file
and four CSP entries.

Providers are tried in order, first answer wins:

| | Free tier | Tested |
|---|---|---|
| **Gemini** | yes | ✅ 14/14 exact, 6/6 scans, no rate limit hit |
| **Groq** | yes | ⚠️ no vision model in its catalogue today — correctly skipped |
| **Mistral** | yes | ⚠️ instant 429 on this account's free tier |
| **OpenRouter** | `:free` models | ⚠️ 429, shared upstream pool is saturated |
| **OpenAI** | no | paid |
| **Claude** | no | paid |

### Model names keep themselves current

This is the part that used to need hand-editing every few months. Nothing here
names a model as gospel:

1. Each provider's model list is **fetched live** and filtered by what the
   provider itself publishes about each model — Mistral's `capabilities.vision`,
   OpenRouter's `architecture.input_modalities` plus `pricing.prompt == 0`,
   Gemini's `supportedGenerationMethods`. Name-matching is the last resort, for
   the providers that publish nothing (OpenAI, Groq).
2. Survivors are sorted by **the digits in the id**, newest first — so
   `gemini-3.8-flash` beats `gemini-3.6-flash`, and `claude-haiku-4-5-20251001`
   beats the same model's older snapshot, with nobody editing a list.
3. If discovery works and finds **nothing** that can see an image, the provider
   is skipped rather than wasting round trips on stale names. That is exactly
   what happens to Groq today.
4. `GEMINI_MODEL`, `GROQ_MODEL`, … pin one model and skip discovery entirely.

Live proof: the committed fallback list said `gemini-3.6-flash`; discovery
found and used `gemini-3.8-flash` without a code change.

### Picking a model: smallest that can do the job, not newest

Measured against a real 14-item Blinkit screenshot:

| | Time | Score |
|---|---|---|
| `gemini-3.5-flash-lite` | **3s** | 14/14 exact |
| `gemini-3.8-flash` | — | `503` every time |

The newest flagship is also the one everyone else is queuing for. Reading a
receipt is not frontier work, so candidates are ordered **small first, newest
among equals** — and whatever actually returned rows last time is tried ahead
of everything, so a warm function goes straight to the model it knows works.

That alone took a scan from 13–21 seconds (occasionally 68) to **under three**.

### What testing found

- **Accuracy.** 14/14 exact across every run — the paid price rather than the
  struck MRP, `Lady Finger ×2` as a quantity rather than a pack size, both
  FREE fees correctly left out. ₹792 to the rupee.
- **Multiple images work.** 2, 3 and 5 screenshots in one scan all succeed,
  and the model deduplicates: the same image sent five times still returned 14
  rows, not 70.
- **Rate limits are generous; contention is the problem.** Four scans back to
  back, 1.9–3.2s each, no limit hit. What used to cost twenty seconds was
  queuing behind the flagship model, not quota.
- **Racing the candidates is worse than ordering them.** Firing four models at
  once to see which answers first burned the per-minute quota in one scan and
  got everything rate-limited. Serial, well ordered, wins.
- **503 is per-model, 429 is per-key.** An overloaded model says nothing about
  its siblings, so a 503 advances the model while a 429 cools the provider.
- **"No credits" is not a rate limit.** OpenAI returns both as 429. Waiting
  sixty seconds does not add money to an account, so the two are told apart —
  one cools for a minute, the other for an hour and says what is wrong.
- **Netlify stops a synchronous function at 60s**, and that is *not*
  configurable from `netlify.toml` — a `timeout` key there is a parse error
  that fails the build. The chain keeps a 24s budget, because somebody is
  waiting, enforced per attempt rather than only between them. If the function
  is stopped anyway, the app asks for text recognition instead of giving up.
- **Scale screenshots by width, not longest side.** A 714×2576 receipt fitted
  to 1600 on its longest side comes out 443px wide, throwing away the
  dimension the text lives in and keeping the one that does not matter.

`GET /.netlify/functions/scan?diagnose=1` lists every provider, whether it is
configured, the models it will actually try today in order, and any cooldown
still running. That is the one call to make when a scan picks a model you did
not expect.

### What the parser has to survive

`scan.js` is deliberately forgiving, because real screenshots are not clean.
It handles prices on their own line (Blinkit/Zepto layout), struck-through
MRPs (the payable amount is the smaller of the two), pack sizes that look like
quantities (`12 x 70 g` is one item, `x2` is two), weights that look like
prices (`500 g`), product thumbnails read as junk before the name, wrapped
product names, rows duplicated by overlapping screenshots, and app furniture
(order ids, totals, "you saved", delivery times).

The one worth knowing about: **Tesseract has never been shown a ₹**, so it
substitutes the nearest glyph it knows — consistently, within one screenshot.
On a Blinkit order every ₹ comes back as a `2`, which turns ₹35 into 235 and a
₹469 basket into ₹53,727. `detectRupeeGlyph()` spots this across the whole
document (no real currency mark anywhere, every amount in the column carrying
the same stray leading character) and undoes it, then says so in a banner
above the list.

`npm test` covers this, in `tests/receipttext.test.mjs` and `src/features/entry/scan.test.ts`.

## 📲 Auto-capture

```
bank SMS / alert email ──► your phone or Gmail ──► /.netlify/functions/capture
                                                        │  read amount, shop, date
                                                        │  (regex, no AI)
                                                        ▼
                                  captured_expenses (pending) ──► push notification
                                                        │
                       dashboard: "₹450 · SWIGGY — what was it for?"  ──► expense
```

### Setting it up

1. `./scripts/db apply capture`, or paste
   [`supabase/capture.sql`](supabase/capture.sql) into the Supabase SQL
   editor.
2. Make sure Netlify has `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. The
   function writes with the service key, because a phone automation cannot
   sign in.
3. *Optional, for notifications:* run `node scripts/vapid-keys.mjs` once and
   put the pair in Netlify, then redeploy:
   ```bash
   netlify link                                   # once, picks the site
   netlify env:set VAPID_PUBLIC_KEY  <public>
   netlify env:set VAPID_PRIVATE_KEY <private> --secret
   ```
   Generate them only once: a new pair silently disconnects every device
   already switched on.
4. In the app: *Settings → Auto-capture*. It shows your capture address and
   key, a switch for notifications on this device, a box to paste a real bank
   message into to see what it reads, and the steps for each forwarder:
   - **iPhone:** a Shortcuts *Message* automation set to *Run Immediately*,
     which POSTs `{ "text": <message>, "source": "sms" }` with
     `Authorization: Bearer <key>`.
   - **Android:** MacroDroid (free): *SMS Received* trigger, *HTTP Request*
     action, raw text body. Sharing a message to the installed app works too.
   - **Bank alert emails, Uber and Rapido receipts:** paste
     [`scripts/gmail-capture.gs`](scripts/gmail-capture.gs) into
     script.google.com, fill in the address and key, and run `installTrigger`
     once. It checks every ten minutes. For a second Gmail account, do the
     same there with the same address and key.

Notifications on iPhone need iOS 16.4+ and the app added to the Home Screen,
then opened from that icon. Safari in a tab cannot receive push.

### What it does and does not do

- **Nothing is filed by itself.** A bank message says *₹450 to SWIGGY*, never
  *Team lunch · Food · billed*. Each payment waits until you add it, finish
  it in the Add form, link it to an expense you already typed in, or dismiss
  it (a transfer to yourself, say).
- **Uber rides come from Uber's own receipt**, so rides paid from Uber Cash are
  caught too. When the bank also reports the ride and names Uber, it is listed
  once. Topping up Uber Cash is not a ride: dismiss it, or the money counts
  twice.
- **Rapido rides come from Rapido's receipt**, at the *Selected Price* it states.
  A bank alert that names the driver is recognised as the same ride and renamed
  Rapido.
- **Rides choose between two types.** The first ride of a weekday, begun before
  1 pm, is offered as *Office* with the company as the note. Every other ride is
  offered as *Transport* with the note left empty. Change either in the form.
- **It ignores what is not a payment:** OTPs, money coming in, refunds,
  autopay reminders, collect requests, failed or declined payments, offers,
  balance alerts. The reason is returned, and the paste box shows it.
- **The same alert never appears twice.** The SMS and the email for one UPI
  payment share a reference number, and that number, or a hash of the text
  when there is none, is unique per person. Dismissed rows are kept for the
  same reason.
- **The key can only add to your own list.** It cannot read anything. Make a
  new one from the same window if it leaks; the old one stops working at once.
- **Known gaps** in the parser: a merchant after *by* (*charged Rs 199 by
  NETFLIX*), an amount written after the number (*450.00 INR*), and
  regional-language alerts. The SMS and the email for one card payment are
  joined by card, amount and time; if either prints no time, dismiss one. The test corpus is
  [`tests/capture.test.mjs`](tests/capture.test.mjs); add the message
  there, with its numbers and names changed, when one is misread.

## 📴 Offline

The service worker precaches the whole built app, so it opens with no signal from the first visit. An expense added offline is held in an IndexedDB outbox (same store as 1.x, so anything queued before the upgrade still goes). It shows as **PENDING**, counts towards the month and the budget, and is sent on reconnect, when the app returns to the foreground, or when you tap the sync chip. A row the server *refuses* is dropped and reported rather than retried forever. A new deploy shows *"A new version is ready — Reload"* instead of swapping code out from under an open form.

## 🛡️ Admin

Hidden entirely until an account has the flag, and off by default. Three steps,
in this order:

**1. Run the migration.** Apply [`supabase/admin.sql`](supabase/admin.sql) in
the Supabase SQL editor. It is safe to re-run. It adds `email`, `full_name` and
`is_admin` to `user_profiles`, creates `app_settings`, `banned_emails`,
`allowed_emails` and `admin_audit`, and replaces the signup trigger with one
that also enforces the block list and the signup switches.

**2. Make yourself an admin.**

```sql
select public.grant_admin('you@example.com');
```

Not a plain `UPDATE`. `is_admin` cannot be self-granted: a trigger refuses any
change to that column that does not come from an admin function, and the SQL
editor is not `service_role` either — so

```sql
update public.user_profiles set is_admin = true where email = '...';   -- refused
```

fails with *`is_admin can only be changed by an administrator`*, which is the
guard doing its job. RLS is row-level, not column-level, so the "manage your
own profile" policy would otherwise have let anyone promote themselves from
the browser console.

`grant_admin()` is `REVOKE`d from `anon` and `authenticated`, so it exists only
for whoever can already open the SQL editor — who owns the database and could
drop the trigger anyway. Use it once, for yourself; everybody after that is
promoted from the panel, where it is audited. Pass `false` as a second
argument to take the flag away again.

If it answers *"No profile with that address"*, that account has no
`user_profiles` row yet — section 1 of the migration backfills existing
accounts, so check `select email from public.user_profiles;`.

**3. Set two Netlify environment variables** (see [Configuration](#-configuration)).
Without them the panel still reads and edits profiles, but blocking, creating,
deleting, password links and *sign in as* all report that they are not
configured — those touch Supabase's own auth tables, which no SQL policy can
reach.

⚠️ `SUPABASE_URL` must be the **direct** project URL
(`https://<ref>.supabase.co`), not the Cloudflare Worker proxy the browser
uses. The function calls Supabase's admin auth endpoints with the service-role
key, and those have no business going through a proxy.

Then *Admin* appears in the sidebar and in Settings.

### What each tab does

**People** — everyone, searchable, with their spend and expense count. Open
one to see their totals, their categories, and their expense log. It is
read-only: an admin can look at somebody's spending without being able to
quietly rewrite it. The actions are make/remove admin, sign in as them,
password reset link, sign out everywhere, block, and delete.

**Access** — two switches. *Allow new accounts* off closes registration
entirely. *Invite only* limits it to the allow list. Below them: create an
account outright with a password you choose, email an invite, or just add an
address to the allow list. Then the blocked list and the allow list.

**Audit** — every admin action, newest first, append-only.

### Signing in as somebody

The honest form of "log in as anyone" is a single-use magic link for their
account. Opening it **replaces your own session in that browser** with theirs —
you are them until you sign out. The panel says so before it hands the link
over, and the attempt is recorded whether or not the link is ever opened.

There is no impersonation mode that keeps you signed in as yourself, because
that would need the app to carry two identities at once and every RLS policy
to understand which one it is answering.

### Blocking

Two halves, and both matter: a row in `banned_emails` stops a *new* account
being created with that address, and `banned_until` on the auth user stops the
*existing* account signing in. Their sessions are ended too, or the block would
wait out the hour an already-issued token stays valid.

## ⏱️ How dates are handled

Expense dates are plain `DATE` values (`YYYY-MM-DD`) representing **calendar
days in India (Asia/Kolkata)**, independent of the device's clock.

All date maths in [`src/lib/dates.ts`](src/lib/dates.ts) operates on those date *strings* via the helpers
at the top of the file (`todayISO`, `monthBounds`, `addDaysISO`, `splitISO`,
`withinRange`). Do not build a `Date` from a stored date and read local getters
off it — that shifts the day for anyone outside IST, and the "add an offset then
read local getters" trick double-shifts for anyone inside it.

```ts
todayISO();                  // '2026-08-31' in Asia/Kolkata, on any device
monthBounds(2026, 8);        // { first: '2026-08-01', last: '2026-08-31' }
withinRange(e.date, f, l);   // plain string comparison — no timezone involved
```

## 🗄️ Database Schema

### Complete Supabase Setup

```sql
-- Enable necessary extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Expenses table
CREATE TABLE expenses (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    amount DECIMAL(10,2) NOT NULL CHECK (amount > 0 AND amount <= 1000000),
    type TEXT NOT NULL,
    note TEXT,
    date DATE NOT NULL,
    billed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Expense Types table
CREATE TABLE expense_types (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(user_id, name)
);

-- User Budgets table (Updated schema)
CREATE TABLE user_budgets (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    monthly_billed_budget DECIMAL(10,2) NOT NULL DEFAULT 0,
    monthly_unbilled_budget DECIMAL(10,2) NOT NULL DEFAULT 0,
    budget_month INTEGER NOT NULL CHECK (budget_month >= 1 AND budget_month <= 12),
    budget_year INTEGER NOT NULL CHECK (budget_year >= 2020),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(user_id, budget_month, budget_year)
);

-- User Profiles table
CREATE TABLE user_profiles (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    requires_password_reset BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes for better performance
CREATE INDEX idx_expenses_user_id_date ON expenses(user_id, date DESC);
CREATE INDEX idx_expenses_user_id_type ON expenses(user_id, type);
CREATE INDEX idx_expenses_user_id_billed ON expenses(user_id, billed);
CREATE INDEX idx_expense_types_user_id ON expense_types(user_id);
CREATE INDEX idx_user_budgets_user_month_year ON user_budgets(user_id, budget_year, budget_month);
```

### Row Level Security (RLS) Policies

```sql
-- Enable RLS on all tables
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;

-- Expenses policies
CREATE POLICY "Users can manage own expenses" ON expenses 
    FOR ALL USING (auth.uid() = user_id);

-- Expense types policies
CREATE POLICY "Users can manage own expense types" ON expense_types 
    FOR ALL USING (auth.uid() = user_id);

-- User budgets policies
CREATE POLICY "Users can manage own budgets" ON user_budgets 
    FOR ALL USING (auth.uid() = user_id);

-- User profiles policies
CREATE POLICY "Users can manage own profile" ON user_profiles 
    FOR ALL USING (auth.uid() = user_id);
```

### Default Data Insertion

```sql
-- Function to create default expense types for new users
CREATE OR REPLACE FUNCTION create_default_expense_types()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO expense_types (user_id, name)
    VALUES 
        (NEW.id, 'Food'),
        (NEW.id, 'Transportation'),
        (NEW.id, 'Entertainment'),
        (NEW.id, 'Utilities'),
        (NEW.id, 'Shopping'),
        (NEW.id, 'Healthcare'),
        (NEW.id, 'Education'),
        (NEW.id, 'Other');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger to automatically create default types for new users
CREATE TRIGGER create_default_types_trigger
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION create_default_expense_types();
```

### Optional migration — recurring expenses

Rent, EMIs and subscriptions. Until you run this, the feature hides itself and
the *Recurring Expenses* window shows you the same SQL with a copy button.
Nothing is ever inserted automatically — due items are *offered* on the
dashboard and you add or skip each one.

```sql
CREATE TABLE IF NOT EXISTS recurring_expenses (
    id               BIGSERIAL PRIMARY KEY,
    user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    amount           DECIMAL(10,2) NOT NULL CHECK (amount > 0 AND amount <= 1000000),
    type             TEXT NOT NULL,
    note             TEXT NOT NULL,
    billed           BOOLEAN NOT NULL DEFAULT FALSE,
    day_of_month     SMALLINT NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
    active           BOOLEAN NOT NULL DEFAULT TRUE,
    last_added_year  INTEGER,
    last_added_month SMALLINT,
    created_at       TIMESTAMPTZ DEFAULT NOW(),
    updated_at       TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE recurring_expenses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage own recurring expenses"
    ON recurring_expenses FOR ALL USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_recurring_user
    ON recurring_expenses(user_id, active);
```

A day-31 rule lands on the 28th/30th in shorter months, and each rule is
stamped with the year/month it was last handled so it never double-books.

### Optional migration — the admin panel

[`supabase/admin.sql`](supabase/admin.sql), applied once. Until you run it the
Admin item never appears and nothing else changes. See [Admin](#-admin).

### Optional migration — auto-capture

[`supabase/capture.sql`](supabase/capture.sql), applied once
(`./scripts/db apply capture`). It adds the inbox of captured payments, one
capture key per person, and the push subscriptions. Until it has run, the
dashboard card never appears and *Auto-capture* says what to run. See
[Auto-capture](#-auto-capture).

### With the Supabase CLI

Sign in once with `supabase login`. Nothing needs `supabase link` or the
database password: [`scripts/db`](scripts/db) names the project with
`--remote`, taking the ref from `scripts/app-config.mjs` (override with `SUPABASE_REF`).

```bash
./scripts/db status            # what this database has, and what to run for the rest
./scripts/db apply capture     # supabase/capture.sql — auto-capture + notifications
./scripts/db apply admin       # supabase/admin.sql — the admin panel
./scripts/db read "select count(*) from expenses"    # read-only, no prompt
./scripts/db query "…"         # anything else; the CLI asks before it writes
```

Every `.sql` file here is safe to re-run. `supabase db push` is not used:
there is no `supabase/migrations/`, so it would report nothing to push and
read like success.

### Optional migration — cross-device settings

The app works without this. Per-user preferences (billed tracking on/off,
default billing status, budget alerts) are stored in `localStorage` and will
also sync to your account if this column exists:

```sql
ALTER TABLE user_profiles
    ADD COLUMN IF NOT EXISTS settings JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Needed once supabase/admin.sql has run: it limits what the browser may
-- write to its own profile row to named columns.
GRANT INSERT (settings), UPDATE (settings) ON user_profiles TO authenticated;
```

Without the column the app silently falls back to device-local storage, so
settings simply won't follow you to a second device.

## 🔧 Configuration

Public settings are compiled into the bundle from [`scripts/app-config.mjs`](scripts/app-config.mjs). It holds committed defaults, overridden by `SUPABASE_URL`, `SUPABASE_PROXY_URL` and `SUPABASE_ANON_KEY` if they are set. The build **refuses** a `service_role`/secret key or a `SUPABASE_URL` that is not a direct Supabase project URL. There is deliberately no `VITE_` prefix: half the variables here are secrets, and "VITE_ means safe to inline" is a dangerous convention to be uniform about.

| Variable | Sets | Also read by |
|---|---|---|
| `SUPABASE_URL` | The Supabase project | `netlify/functions/`, so it must be the **direct** `https://<ref>.supabase.co`, never the proxy |
| `SUPABASE_PROXY_URL` | A Cloudflare Worker in front of Supabase, for ISPs that will not route to `*.supabase.co`. Blank talks to Supabase directly | browser only |
| `SUPABASE_ANON_KEY` | The publishable key | `netlify/functions/`, as the apikey header |

These are public by design; the publishable key grants only what Row Level Security allows.

### Secrets — Netlify only

Read server-side by `netlify/functions/`, never written into `scripts/app-config.mjs`,
never delivered to a browser.

| Variable | Needed for | Effect if unset |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | The admin panel's auth actions | Block, create, delete, password links and *sign in as* report that they are not configured. Bypasses every RLS policy — Netlify's environment and nowhere else. |
| `GEMINI_API_KEY` | The receipt scanner | Skipped. With none of the six set, scanning is unavailable — there is no on-device fallback. |
| `GROQ_API_KEY` | The same | Skipped. |
| `MISTRAL_API_KEY` | The same | Skipped. |
| `OPENROUTER_API_KEY` | The same | Skipped. |
| `OPENAI_API_KEY` | The same | Skipped. |
| `ANTHROPIC_API_KEY` | The same | Skipped. |
| `GEMINI_MODEL`, `GROQ_MODEL`, … | Pinning a model | Each provider discovers its own, newest first. Set one only to override that. |
| `SCAN_MAX_IMAGES` | Screenshots per scan | Defaults to 5. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Push notifications (capture alerts and reminders) | No push; the Notifications section says so. Generate once with `node scripts/vapid-keys.mjs`. |
| `SCAN_TIME_BUDGET_MS` | How long the chain may take | Defaults to 24000. Netlify's own ceiling is 60s. |

Providers are tried **in that order** and the first that answers wins. A 429
puts that provider on a cooldown; "no credits remaining" is told apart from a
rate limit and cooled for an hour, because waiting a minute will not add money
to an account.

`SECRETS_SCAN_ENABLED` is left **on** in `netlify.toml`: it fails the build if
either secret turns up in a deployed file. The public names are listed in
`SECRETS_SCAN_OMIT_KEYS`, because they are compiled into the bundle on purpose
and the scanner would otherwise fail every build for finding exactly what it
was told to put there. `SUPABASE_SERVICE_ROLE_KEY` and `GEMINI_API_KEY` are
deliberately *not* omitted — catching those is the entire point.

### Why the defaults stay committed

`scripts/app-config.mjs` ships with real values rather than blanks. They are public
information either way, so emptying them buys no secrecy, and it costs:
`npm run dev` would serve an app that cannot reach any database, and a
mis-set Netlify variable would produce a white screen instead of a working
site. "Replace it later without touching code" is already what the variables
above are for.

One thing worth knowing if this repo is public: a fork points at *your*
project by default. RLS means a stranger only ever sees their own rows, but
they can still create an account and use your quota. The control for that is
*Admin → Access → Allow new accounts*, not hiding a key that is public by
design.

## 🛡️ Security

- **Row Level Security** on every table; the browser holds only the publishable key. `is_admin` cannot be self-granted (a trigger refuses it), and the browser may write only named columns of its own profile row.
- **Content-Security-Policy** `script-src 'self'`. Nothing is loaded from a CDN, and `connect-src` lists only this site and the configured Supabase origins. `scripts/check-csp.mjs` fails the build if it is loosened; the browser suite runs under it.
- **No secrets in the bundle.** `scripts/check-bundle-secrets.mjs` fails the build on server-only code or key-shaped strings, and Netlify's secret scanner and the Gitleaks workflow are both on.
- **Rendering:** React escapes everything; there is no `innerHTML` of user or bank-message text, and the Excel export writes every note as a text cell, never a formula (there is no CSV export).
- **Links:** `/secure-email-link` follows only https links to this site or our own Supabase project, and a notification can only open a page of this app.
- **Service worker** never caches Supabase or function responses.
- **CI** (`.github/workflows/ci.yml`) runs the lint, the tests, the browser suite, the build and `npm audit` on every push, and the live site is deployed only when they pass; Dependabot keeps npm and Actions current.

## 📝 License

MIT — see [LICENSE](LICENSE).
