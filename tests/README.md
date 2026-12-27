# Tests

None of them touches the real database, and none needs a `.env` or a key.

```bash
npm test             # unit tests, then the server tests: a few seconds
npm run test:e2e     # builds the app with a fake database and drives it in Chrome: under a minute
```

CI runs `npm test` and `npm run build` on every push. It does **not** run the browser suite or `npm run lint`, so run those yourself before pushing.

| Suite | Files | What it covers |
|---|---|---|
| Unit (Vitest) | `src/**/*.test.ts`, beside the code | Dates, money and other core rules, quick add, voice, scanner helpers, insights, filters, recurring, import and export, shop names |
| Server (plain Node) | `tests/*.test.mjs` | The Netlify functions and what they share |
| Browser (puppeteer-core) | `tests/e2e.mjs` | The built app, from sign-in to every screen |

To run part of it:

```bash
npx vitest run src/features/entry     # one folder of unit tests
npm run test:watch                    # unit tests, again on each save
node tests/capture.test.mjs           # one server test
node tests/e2e.mjs                    # the browser suite on the last build:e2e
```

`node tests/e2e.mjs` alone tests the old build. After a change in `src/`, use `npm run test:e2e`.

## Server tests

Each file is a script that prints ✓ or ✗ and exits with an error if anything failed. The network is replaced by a fake `fetch`.

| File | What it proves |
|---|---|
| `capture.test.mjs` | Bank messages and ride receipts are read correctly, what is not a payment is ignored, and one payment is filed once |
| `webpush.test.mjs` | A notification can be decrypted the way a phone does it, and its signature is valid |
| `reminders.test.mjs` | Which scheduled notifications are due, and that none is sent twice |
| `receipttext.test.mjs` | Plain text from OCR.space becomes receipt rows |
| `scan.test.mjs` | An AI reader that hangs does not use up the others' time |

### A bank message was misread

1. Add it to `DEBITS` in `capture.test.mjs`, or to `IGNORED` if it is not a payment. Keep its exact shape: line breaks, asterisks, spacing.
2. **Change every number, name and link first.** This repository is public.
3. Run `node tests/capture.test.mjs` and watch it fail.
4. Fix `netlify/lib/txnparse.mjs`.

Dates in that file are read as if today were 4 December 2026, so give the message a date just before that.

## Browser suite

It uses the Chrome you already have. Set `CHROME_PATH` if it is not found. `vite build --mode e2e` swaps the Supabase client for [`mock-supabase.ts`](mock-supabase.ts), an in-memory fake with about seven months of sample data, and writes to `dist-e2e/`. The fake never reaches the production build.

It covers:

- sign-in, and a first visit that must not reload itself
- Home, quick add, and text that tries to inject HTML
- every route, on desktop and at 390 px
- search, the Add sheet and the themes
- captured payments: one-tap save, undo, naming a shop, the warning when messages stop
- Settings, the profile photo and the Help checklist
- Insights at phone widths with large amounts
- the longest, strangest and emptiest data on a small phone
- the last evening of a month in India, seen from a device in Los Angeles

Pages are served with the production Content-Security-Policy. The steps also check for console errors, page errors, failed requests and policy violations.

**Adding a check:** put it in a `step(...)` and call `check(name, ok, detail)`. Only failures are printed, with `detail`, so put the value you saw there. A `step` that throws counts as one failure, and the rest still run. `newPage({ mobile, now, tz })` gives a signed-out page, with a fixed clock or time zone if you need one.

## Trying odd data by hand

Run `npm run dev:mock`, open <http://localhost:5174> and add one of these to the address:

| Address | Data |
|---|---|
| `?data=worst` | The longest values the app accepts |
| `?data=one` | A single expense |
| `?data=empty` | Nothing at all |
| `?data=many` | 3,000 more expenses |
| `?data=demo` | Back to the normal sample |

The choice lasts for that tab.

## Screenshots

With `npm run dev:mock` running in another terminal:

```bash
node tests/shot.mjs tests/screenshots / /insights --mobile --light
```

It signs in to the sample account, saves a full-page picture of each address and prints console errors. Leave out `--mobile` for desktop and `--light` for the dark theme. `tests/screenshots/` is ignored by Git.
