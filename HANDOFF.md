# MyExpenseTracker: handoff

For any AI coding session, on any device, and for the owner. Last updated 2026-12-30, at version 2.4.6. **Everything asked for so far is built and live. There is no half-finished work.**

Read this file first, then the part of the [README](README.md) you need. The README explains how each feature works. This file holds what the code cannot tell you: where things stand, what was decided and why, and what not to try again. If this file and the code disagree, trust the code and correct this file.

**This repository is public.** Never put any of these in a file, commit, issue or pull request:

- secrets, tokens or capture keys
- real bank messages, card endings, amounts, names or email addresses
- the description of a security hole

## Where things stand, 2026-12-30

| | |
|---|---|
| **Live site** | <https://mypersonalexpensetracker.netlify.app>, version 2.4.6 |
| **Code** | `sdukesameer/MyExpenseTracker`, branch `main`. A push to `main` deploys the site once CI passes |
| **Database** | Supabase, one production project. There is no staging copy. `./scripts/db status` shows every part as present |
| **Last checks** | Lint, types, 125 unit tests, the server tests and 112 browser checks pass. CI, the secret scan and CodeQL pass |
| **Open pull requests and issues** | None |

**Not proven on real devices or data**

- A Rapido receipt arriving by itself from Gmail. Uber receipts do.
- A real HDFC card email since the 2.4.3 fix. Stored messages were replayed through the new reader and read correctly.
- A real receipt scan since the 2.4.2 timing change.
- The row swipe on a real phone. A flick opens or closes it now.
- The layout on a real iPhone. Only Chrome at phone sizes was used.

**Left for the owner**

1. Scan one real receipt on the phone.
2. Take a Rapido ride and check that it appears on Home within about 10 minutes of the receipt email.
3. File or dismiss the payments waiting on Home. They count in no total until then.

## Start on a new device

1. Install Node 22 or newer, Git and Chrome. Chrome is needed for the browser tests; set `CHROME_PATH` if it is not found.
2. Run:

   ```bash
   git clone https://github.com/sdukesameer/MyExpenseTracker.git
   cd MyExpenseTracker
   npm ci
   npm run dev:mock     # http://localhost:5174, sample data in memory, safe to click anything
   ```

3. `npm run dev` uses the **real database**. The page works without a `.env`. The functions (scanner, capture, admin) need the secrets listed in [.env.example](.env.example).
4. For database work, install the Supabase CLI and run `supabase login` once. No link or database password is needed. `scripts/db` is a Bash script, so on Windows run it from Git Bash or WSL.
5. For Netlify settings, install the Netlify CLI and run `netlify login`, then `netlify link`.

These do **not** come with the clone: `.env`, the CLI sign-ins, the Netlify variables, and the two Gmail scripts, which live in the owner's Google accounts. Netlify shows secret values masked, so a key cannot be copied back out of it. Get it from the provider instead.

On Windows, use an upper-case drive letter in the working folder (`C:\`), or vitest fails with "failed to find the current suite".

## Making a change

1. `git pull` first. Another device may have pushed.
2. Work on `main`. The owner prefers that to branches.
3. A bug fix gets a test that fails without it.
4. Run every check. The first four can run at the same time:

   ```bash
   npm run lint
   npm run typecheck
   npm test
   npm run build
   npm run test:e2e
   ```

   CI runs all of these too, and the site deploys only if they pass. [tests/README.md](tests/README.md) explains each suite.

5. Check a changed screen at 320 and 390 px wide, in both themes, with awkward data: `npm run dev:mock`, then add `?data=worst`, `one`, `empty` or `many` to the address.
6. Review the diff before committing it.
7. For a release, run `npm version <x.y.z> --no-git-tag-version` and add a line under "What's new" in the README. Settings shows the version from `package.json`.
8. **Commit, push and deploy only when the owner asks.** Push as the GitHub account `sdukesameer`. If `gh` was on another account, switch it back afterwards.
9. After a push, wait for CI and then the deploy (about 3 minutes in all), open the site and look for console errors. `GET /.netlify/functions/capture` should answer `"ready":true`. Then check that CI passed.
10. Update "Where things stand" in this file in the same push.

## Rules that must not be broken

- **Ask before any write to the live database.** Reads are fine: `./scripts/db read "select …"`. For a write, look at the current rows, rehearse the same statement between `begin;` and `rollback;`, apply it, then compare the row counts.
- **Change the database before pushing code that depends on it.**
- **Filter by `user_id`.** The database has more than one account, and `scripts/db` is not limited by row-level security.
- **The service-role key stays in Netlify and `.env`.** Never give a variable a `VITE_` prefix.
- **Every new table needs row-level security** and a policy, or no policy at all if only the server uses it.
- **Never print `.env`, tokens or keys**, not even to check them. Test that they are set.
- **Don't generate new VAPID keys.** A new pair silently disconnects every device.
- **Don't tell the owner to press "Make a new key"** in Auto-capture unless the key has leaked. It stops the phone and both Gmail scripts until each is updated.
- **Nothing files itself.** A captured payment becomes an expense only when the owner confirms it.
- **It stays free.** No paid AI or service. Bank messages are read with patterns, not AI.
- **ESLint stays at zero.** Disable a rule only on one line, with the reason.
- `supabase db push` does nothing here, because there is no migrations folder. Use `./scripts/db apply capture`, `notify` or `admin`. Each file is safe to re-run.

## How it fits together

React 19, TypeScript, Vite, Tailwind 4 and TanStack Query in the browser; four Netlify functions; Supabase for data and sign-in. The README has the diagram and the folder table.

| To change | Start here |
|---|---|
| How a bank message, or an Uber or Rapido receipt, is read | `netlify/lib/txnparse.mjs`, and first a message in `tests/capture.test.mjs` |
| Filing, repeats and the notification for a payment | `netlify/functions/capture.mjs` |
| Shop names shown to the owner | `src/features/capture/shops.ts`. The capture function uses it too |
| The type and note suggested for a payment | `guessCapture` and `guessRide` in `src/features/capture/api.ts` |
| Payments waiting on Home | `src/features/capture/CaptureInbox.tsx` |
| Receipt scanning | `netlify/functions/scan.mjs`, `netlify/lib/receipttext.mjs`, `src/features/entry/scan.ts` |
| Quick add and voice | `src/features/entry/parser.ts`, `voice.ts` |
| Any read or write of expenses | `src/lib/data.ts`. All expenses load once, and every screen is worked out from that copy |
| Expenses added offline | `src/lib/outbox.ts` |
| Scheduled notifications | `netlify/functions/reminders.mjs`, every hour at :05 |
| Colours, spacing, motion | The tokens in `src/index.css`, the components in `src/components/ui.tsx` |
| Updates and installing | `public/sw.js`, `src/lib/pwa.ts` |
| Admin | `src/routes/Admin.tsx`, `netlify/functions/admin.mjs`, `supabase/admin.sql` |

**Tables:** `expenses`, `expense_types`, `user_budgets`, `user_profiles`, `recurring_expenses`, `captured_expenses`, `capture_keys`, `push_subscriptions`, `notification_log`, and for the admin panel `app_settings`, `banned_emails`, `allowed_emails`, `admin_audit`. The first five are created by the SQL in the README, the rest by the files in `supabase/`.

Synced preferences, including the photo and renamed shops, are JSON in `user_profiles.settings`. Defaults are in `src/lib/settings.ts`.

## Decisions, and why

### Auto-capture

| Decision | Why |
|---|---|
| ✓ on a payment fills the Add form instead of saving | The owner wants to add a note or scan the receipt first |
| A separate one-tap **Save** appears only for shops filed before | Quick for daily small payments, with Undo |
| The link on the form's bar is **Not an expense**, and it dismisses the payment | The owner chose this. Putting the payment back on the card was tried twice and rejected |
| Dismissed payments are kept | The same alert arriving again is then recognised |
| The whole message is stored | The owner's own type names are looked for in it |
| The database keeps the bank's name for a shop; the display name is worked out later | The next message from that shop will say the same thing, so a rename keeps working |
| A blank shop is better than a wrong one | The name is the notification's title |
| First ride of a weekday, begun before 1 pm: **Office**, with the company as the note. Other rides: **Transport**, note empty | This is how the owner files rides. The 1 pm limit was picked from when past office rides were logged. It beats the remembered type, because one shop is two kinds of expense |
| A bank alert that names Uber, with no receipt, gets no suggestion | It may be an Uber Cash top-up |

**How repeats are recognised,** in this order:

1. The bank's reference number, or a hash of the text when there is none. This is unique for each person in the database.
2. The same amount, account and moment, within 5 seconds. This joins the SMS and the email for one card payment, whose clocks can differ by a second. Two different reference numbers are always two payments.
3. A ride receipt and a bank alert with the same amount, within a day, where the alert names the company or the driver. Rides paid from Uber Cash are never joined to an alert.

**HDFC emails** have their own traps:

- The card email has a line starting "To check your available balance", which once became the shop. The shop is after "ending 1234 towards".
- `RAZ*` and `PYU*` before a name are payment gateways, and are removed.
- The RuPay UPI email hides the payee except for the last characters, shown as `UPI ••1666`. An ending of `.rzp` is Razorpay's own and names nobody, so it stays blank. `iggy` is shown as Swiggy.

**Gmail:** [scripts/gmail-capture.gs](scripts/gmail-capture.gs) runs in two of the owner's Google accounts, every 10 minutes, with the same address and key. One gets only bank mail and may stay on the older script. The other gets ride receipts and needs the current `QUERY` lines. The script looks back 2 days. For an older message, use Settings → Auto-capture → **Try it with a real message**. A change to this file does nothing until the owner pastes it into Google.

**Payments waiting:** the nightly reminder is on by default and shares the reminder time in Settings. It is logged under the kind `daily` with the period `<date>:pending`, because `notification_log` accepts only four kinds and this needed no database change. It replaces the "Nothing logged today" nudge on the same night.

### Receipts

- The free AI readers are tried in order, small models first. The whole chain gets 24 seconds and each reader 9, so one that hangs cannot use up the others' time.
- OCR.space is the last resort, and its result is marked for checking. It confuses ₹ with digits. For a captured payment only the item names are used, and the bank's amount stays.
- On-device text reading (Tesseract) was removed for that reason. Don't bring it back.

### Look

- Neutral grey surfaces, with pink from the piggy bank icon as the only accent (maroon in the light theme). Red, amber and green carry meaning only.
- No gradients, glows, emoji icons, capital labels or bouncy motion. Spacing is in steps of 4 px. A one-sentence label has no full stop.
- Text contrast is at least 4.5 to 1 in both themes.
- The icon is a piggy bank because the earlier ₹ icon looked like the owner's SplittyWise app. Changing only the colour was not enough.
- **Home must not jump while it loads.** The month card's placeholder has the shape of the real card, and the list waits up to 1.5 seconds for the notices above it (`useNoticesSettled` in `Home.tsx`). A new notice above the list needs its request added there. A browser test measures it.
- A swiped row moves without a React render for each step, and speed counts as well as distance (`src/lib/drag.ts`). Its two hidden buttons are `inert` until it is open, so the keyboard cannot reach them.
- The month card is drawn like a khata page, with a double line under the total.

### Platform

- All dates are calendar days in India. Use `src/lib/dates.ts`, never the device's or the server's local date.
- A new version waits for the owner to tap **Reload**, so an open form is never lost. The first visit must not reload itself. That was a real bug.
- **CI starts the live deploy.** Netlify skips its own build for a push to `main` and lists it as canceled, which is normal. The `deploy` job in `.github/workflows/ci.yml` then calls a Netlify build hook, kept in the GitHub secret `NETLIFY_BUILD_HOOK`. To deploy again without a new commit, re-run that job. If the hook is lost, make a new one for `main` in Netlify and update the secret.
- **TypeScript stays below 6.1** until `typescript-eslint` supports a newer one. Dependabot PR #12 (TypeScript 7) was closed for this. Close a new one too, until `npm view @typescript-eslint/parser peerDependencies` allows it.
- `puppeteer-core` is used only by the browser tests.

## Known limits

- Rapido's receipt shows only the price selected at the start. If the owner paid another amount, they edit it.
- There is no Ola receipt reader. Ola shows up only when a bank alert names it.
- A tip added after an Uber ride does not change the amount.
- A ride paid by bank shows twice if the alert names neither the company nor the driver.
- Transfers between the owner's own accounts look like payments. They dismiss them with ✕.
- Notifications on iPhone need iOS 16.4 or later and the app opened from the Home Screen.
- iOS keeps an old app icon until the app is deleted from the Home Screen and added again. Notifications then have to be turned on again.

## Ideas, not started

Build these only if the owner asks.

- Recognise transfers between the owner's own accounts, and suggest dismissing them. It was offered, and the owner chose the other ideas first.
- An Ola receipt reader, once there is a real receipt to copy the shape from.
