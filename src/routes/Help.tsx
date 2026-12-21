/* ---------------------------------------------------------------------------
   Help — what the app does, how to use it, and (for an admin) what this
   deployment still needs.

   The how-to is static: it is read, not computed. The one live part is the
   admin's "Site setup" list, which asks the database and the Netlify
   functions what is actually there, because "did I run that migration?" is a
   question the README cannot answer.
   --------------------------------------------------------------------------- */

import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, BellRing, Check, ChevronDown, CircleHelp, Copy, Download, Keyboard, Mic, Repeat, ScanLine, Sparkles, Target, Upload, WifiOff, X, Zap } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { useExpenses, useBudgets, useTypes } from '@/lib/data'
import { DEFAULT_TYPES } from '@/lib/config'
import { ago, lastHeard, useCaptured, useCaptureSeen } from '@/features/capture/api'
import { supabase } from '@/lib/supabase'
import { openAdd } from '@/lib/ui-store'
import { currentYM } from '@/lib/dates'
import { usePwa } from '@/lib/pwa'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/cn'
import { Button, Spinner } from '@/components/ui'

export default function Help() {
  const { isAdmin } = useAuth()
  return (
    <div className="space-y-5">
      <section className="aurora animate-rise rounded-[28px] p-6 md:p-8">
        <CircleHelp className="size-8 text-white/80" />
        <h2 className="mt-3 font-display text-2xl font-semibold md:text-3xl">Log a spend in two taps. See where the month is going.</h2>
        <p className="mt-2 max-w-2xl text-white/75">
          Expenses is a personal ledger: type, say or scan what you spent, forward your bank's alerts so nothing is forgotten, and set a budget so you know what is left per day — on your phone, offline, and as an installed app.
        </p>
      </section>
      <FirstSteps />
      <section className="card card-pad">
        <h2 className="text-lg font-semibold">How it works</h2>
        <div className="mt-3 divide-y divide-line">
          {TOPICS.map((t) => (
            <Topic key={t.id} {...t} />
          ))}
        </div>
      </section>
      <Shortcuts />
      {isAdmin && <SiteSetup />}
    </div>
  )
}

/* ----------------------------- first steps ------------------------------- */

function FirstSteps() {
  const { expenses } = useExpenses()
  const { budgetFor } = useBudgets()
  const pwa = usePwa()
  const { settings } = useAuth()
  const { names } = useTypes()
  const { available } = useCaptured()
  const { seen } = useCaptureSeen(available)
  const heard = lastHeard(seen)
  // An icon, a colour, or a list that is no longer the one every account starts with.
  const ownCategories =
    Object.keys(settings.typeIcons).length + Object.keys(settings.typeColors).length > 0 ||
    (names.length > 0 && (names.length !== DEFAULT_TYPES.length || names.some((n) => !DEFAULT_TYPES.includes(n))))
  const ym = currentYM()
  const steps: { done: boolean; title: string; text: string; action: ReactNode }[] = [
    { done: expenses.length > 0, title: 'Add an expense', text: 'Type “450 lunch” in the box on Home, or tap +.', action: <Button size="sm" variant="soft" onClick={() => openAdd()}>Add one</Button> },
    { done: !!budgetFor(ym.year, ym.month), title: 'Set this month’s budget', text: 'Home then shows what is left per day.', action: <GoLink to="/budget">Budget</GoLink> },
    { done: ownCategories, title: 'Make the categories yours', text: 'Rename, merge, and pick an icon and colour for each.', action: <GoLink to="/settings#categories">Categories</GoLink> },
    { done: pwa.installed, title: 'Install the app', text: pwa.isIOS ? 'Safari → Share → Add to Home Screen.' : 'Full-screen, offline, and able to notify you.', action: <GoLink to="/settings#app">How</GoLink> },
    { done: !!heard, title: 'Forward your bank alerts', text: heard ? `Working — last message ${ago(heard.at)}.` : 'Each payment waits on Home for a note — nothing is forgotten.', action: <GoLink to="/settings#capture">Set up</GoLink> },
  ]
  const done = steps.filter((s) => s.done).length
  return (
    <section className="card card-pad">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">Your first five minutes</h2>
        <span className="text-sm text-ink-3">
          {done} of {steps.length} done
        </span>
      </div>
      <div className="mt-3 space-y-1">
        {steps.map((s) => (
          <div key={s.title} className="flex items-center gap-3 rounded-2xl py-2">
            <span className={cn('grid size-8 shrink-0 place-items-center rounded-full border-2', s.done ? 'border-good bg-good text-white' : 'border-line-strong')}>{s.done && <Check className="size-4" />}</span>
            <div className="min-w-0 flex-1">
              <p className={cn('font-medium', s.done && 'text-ink-3 line-through')}>{s.title}</p>
              <p className="text-sm text-ink-3">{s.text}</p>
            </div>
            {!s.done && s.action}
          </div>
        ))}
      </div>
    </section>
  )
}

function GoLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="inline-flex h-9 shrink-0 items-center gap-1 rounded-2xl bg-brand/15 px-3 text-sm font-semibold text-brand-ink hover:bg-brand/25">
      {children} <ArrowRight className="size-3.5" />
    </Link>
  )
}

/* -------------------------------- topics --------------------------------- */

const Code = ({ children }: { children: ReactNode }) => <code className="rounded-md bg-surface-3 px-1.5 py-0.5 text-[13px] text-ink">{children}</code>

const TOPICS: { id: string; icon: typeof Zap; title: string; body: ReactNode }[] = [
  {
    id: 'quick',
    icon: Zap,
    title: 'Quick add — word order does not matter',
    body: (
      <>
        <p>
          Each part is found by what it <em>is</em>, not where it sits: the first number (or sum) is the amount, any words matching one of your categories are the type, and the rest is the note.
        </p>
        <ul className="mt-2 space-y-1">
          <li><Code>450 swiggy</Code> and <Code>swiggy 450</Code> — the same ₹450.</li>
          <li><Code>office 450 lunch food</Code> — Food is plucked out; the note is “office lunch”.</li>
          <li><Code>dinner 120+80</Code> — sums work anywhere; ₹200.</li>
          <li><Code>45 uber</Code> — filed the way you filed the last Ubers.</li>
          <li><Code>1.2k flight</Code> — ₹1,200.</li>
        </ul>
        <p className="mt-2">
          The type comes from, in order: words that are one of your categories, a word you have used in a note before, then a guess learned from your own notes. If nothing is sure it asks rather than guessing wrong. Repeated items become one-tap chips under the box.
        </p>
      </>
    ),
  },
  {
    id: 'voice',
    icon: Mic,
    title: 'Speak it',
    body: (
      <p>
        Tap the mic beside the quick-add box and say <em>“four fifty swiggy”</em>. Spoken prices are read the way they are said — “four fifty” is ₹450, “fifty four” is ₹54 — and a currency word ends the number, so “forty rupees dinner for two” is ₹40. What you said lands in the box for you to check; nothing is saved by voice alone. Where the browser has no speech recognition the mic is not shown.
      </p>
    ),
  },
  {
    id: 'scan',
    icon: ScanLine,
    title: 'Scan an order or receipt',
    body: (
      <p>
        In the Add sheet, tap <strong>Scan</strong> and pick one or more screenshots of a Zepto, Blinkit, Instamart or Swiggy order (or a photo of a bill). Each line becomes an editable row: untick what is not yours, fix a count or a price, and the kept lines are summed into the amount and written into the note as <Code>Milk ×2 + Potato ×1</Code>. The reader’s name is shown, so if a scan is wrong you know which model read it.
      </p>
    ),
  },
  {
    id: 'capture',
    icon: BellRing,
    title: 'Auto-capture bank alerts',
    body: (
      <p>
        Forward payment SMS (iPhone Shortcuts, MacroDroid on Android) or alert emails (a free Google Apps Script) to your capture address. Each payment appears on Home as <em>“₹450 · SWIGGY — what was it for?”</em>, with the type guessed. Nothing is filed by itself: ✓ finishes it in the Add form, ✕ dismisses it, and “Same one” links it to something you already typed. A shop you have filed before gets a one-tap <strong>Save</strong>. If the bank’s name for a shop means nothing to you, <strong>Rename the shop</strong> once and it sticks. If messages stop arriving for a few days, Home tells you. OTPs, refunds, money coming in and failed payments are ignored. Set it up in <Link className="text-brand-ink underline" to="/settings#capture">Settings → Auto-capture</Link>.
      </p>
    ),
  },
  {
    id: 'budget',
    icon: Target,
    title: 'Budgets and alerts',
    body: (
      <p>
        Set a budget for any month (past months and next month too) — split into billed and unbilled if you track that. Home then shows what is left, what you can spend per remaining day, and where the month ends at this pace. Add alert levels (say 75% and 100%); each fires once a month, and only the highest crossed. Per-category limits show as bars on Home.
      </p>
    ),
  },
  {
    id: 'recurring',
    icon: Repeat,
    title: 'Recurring expenses',
    body: (
      <p>
        Rent, EMIs and subscriptions. On their day each month they are offered on Home — add or skip each one, or add them all. Nothing is inserted behind your back, and a rule on the 31st lands on the last day of shorter months. Home also shows what is coming up in the next 10 days, and points out things you log every month that have no rule yet. Manage them in <Link className="text-brand-ink underline" to="/settings#recurring">Settings → Recurring</Link>.
      </p>
    ),
  },
  {
    id: 'offline',
    icon: WifiOff,
    title: 'Offline',
    body: (
      <p>
        The app opens with no signal. An expense added offline is kept on the device, marked <strong>PENDING</strong>, counted in your totals, and sent as soon as the connection is back (tap the sync chip at the top to send it now). Reading everything else needs a connection.
      </p>
    ),
  },
  {
    id: 'install',
    icon: Download,
    title: 'Install as an app',
    body: (
      <p>
        On Android, Chrome or Edge: <strong>Install</strong> on Home or in Settings → App. On iPhone: Safari → Share → <strong>Add to Home Screen</strong>, then open it from that icon (notifications on iPhone need this, iOS 16.4+). Long-press the icon for <em>Add expense</em>, <em>Scan</em> and <em>Insights</em> shortcuts; sharing a bank SMS to the app sends it to auto-capture. You can lock it behind Face ID or a fingerprint in Settings → App & security.
      </p>
    ),
  },
  {
    id: 'notify',
    icon: BellRing,
    title: 'Notifications',
    body: (
      <p>
        Turn them on per device in <Link className="text-brand-ink underline" to="/settings#notifications">Settings → Notifications</Link>: a ping the moment a bank payment is captured, an evening nudge if you logged nothing that day, a heads-up when a budget level is crossed or a recurring expense falls due, and an optional weekly summary. The app icon shows how many payments wait for a note.
      </p>
    ),
  },
  {
    id: 'data',
    icon: Upload,
    title: 'Import, export and backup',
    body: (
      <p>
        Import from an Excel or CSV file, paste cells straight from a spreadsheet, or type rows into a grid. Columns are matched by name (<Code>Date, Type, Note, Amount, Billed</Code>), so an export imports straight back. Export any filtered view from Activity to Excel, with totals and the budget. Settings → Import &amp; export also downloads a full JSON backup of everything.
      </p>
    ),
  },
  {
    id: 'dates',
    icon: Sparkles,
    title: 'Dates and privacy',
    body: (
      <p>
        Every date is a calendar day in India, whatever your device’s clock says — the month never rolls over early. The eye icon blurs every amount for when you show the app to someone. Your data lives in your own account behind row-level security; only you (and an administrator, read-only) can see it.
      </p>
    ),
  },
]

function Topic({ icon: Icon, title, body, id }: (typeof TOPICS)[number]) {
  const [open, setOpen] = useState(() => window.location.hash === `#${id}`)
  return (
    <div id={id} className="scroll-mt-20">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-3 py-3.5 text-left">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand/12 text-brand-ink">
          <Icon className="size-[18px]" />
        </span>
        <span className="flex-1 font-medium">{title}</span>
        <ChevronDown className={cn('size-4 text-ink-3 transition', open && 'rotate-180')} />
      </button>
      {open && <div className="animate-fade-in pb-4 pl-12 text-sm leading-relaxed text-ink-2">{body}</div>}
    </div>
  )
}

function Shortcuts() {
  const keys: [string, string][] = [
    ['N', 'Add an expense'],
    ['/  or  Ctrl K', 'Search everything'],
    ['G then H · A · B · I · S', 'Home · Activity · Budget · Insights · Settings'],
    ['?', 'This page'],
    ['Esc', 'Close the open sheet'],
  ]
  return (
    <section className="card card-pad hidden md:block">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Keyboard className="size-5" /> Keyboard shortcuts
      </h2>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {keys.map(([k, v]) => (
          <div key={k} className="flex items-center gap-3 text-sm">
            <kbd className="min-w-24 rounded-lg border border-line-strong bg-surface-2 px-2 py-1 text-center font-mono text-xs">{k}</kbd>
            <span className="text-ink-2">{v}</span>
          </div>
        ))}
      </div>
    </section>
  )
}

/* ------------------------------ site setup ------------------------------- */

async function tableExists(table: string, column = '*'): Promise<boolean> {
  try {
    const { error } = await supabase.from(table).select(column).limit(1)
    // A table the browser may not read (notification_log is service-role only) still exists.
    return !error || /permission denied/i.test(error.message)
  } catch {
    return false
  }
}

async function functionStatus(url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, { method: 'GET' })
    if (!res.ok) return null
    return (await res.json()) as Record<string, unknown>
  } catch {
    return null
  }
}

const NETLIFY_ONLY = 'Not reachable from here — it runs on Netlify, not on a local dev server.'

/** true = there, false = missing, null = cannot tell from here. `fix` is shown only when missing. */
const CHECKS: { label: string; test: () => Promise<boolean | null>; fix: string; unknown?: string }[] = [
  {
    label: 'Recurring expenses table',
    test: () => tableExists('recurring_expenses'),
    fix: 'Settings → Recurring shows the SQL with a copy button. Run it with ./scripts/db query "<the SQL>", or in the Supabase SQL editor.',
  },
  {
    label: 'Settings follow you between devices',
    test: () => tableExists('user_profiles', 'settings'),
    fix: `./scripts/db query "alter table user_profiles add column if not exists settings jsonb not null default '{}'::jsonb; grant insert (settings), update (settings) on user_profiles to authenticated"`,
  },
  { label: 'Admin migration', test: () => tableExists('user_profiles', 'is_admin'), fix: './scripts/db apply admin' },
  {
    label: 'Auto-capture tables',
    test: async () => (await tableExists('captured_expenses')) && (await tableExists('capture_keys')),
    fix: './scripts/db apply capture',
  },
  { label: 'Notification devices table', test: () => tableExists('push_subscriptions'), fix: './scripts/db apply capture' },
  { label: 'Reminder log (daily / budget / weekly pushes)', test: () => tableExists('notification_log'), fix: './scripts/db apply notify' },
  {
    label: 'Capture function can store messages',
    test: async () => {
      const s = await functionStatus('/.netlify/functions/capture')
      return s ? !!s.ready : null
    },
    fix: 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Netlify (netlify env:set … --secret), then redeploy.',
    unknown: NETLIFY_ONLY,
  },
  {
    label: 'Push notifications (VAPID keys)',
    test: async () => {
      const s = await functionStatus('/.netlify/functions/capture')
      return s ? !!s.push : null
    },
    fix: 'node scripts/vapid-keys.mjs, then netlify env:set VAPID_PUBLIC_KEY <public> and netlify env:set VAPID_PRIVATE_KEY <private> --secret, then redeploy. Generate the pair once: a new pair switches off every device already on.',
    unknown: NETLIFY_ONLY,
  },
  {
    label: 'Receipt scanner',
    test: async () => {
      const s = await functionStatus('/.netlify/functions/scan')
      return s ? !!s.ready : null
    },
    fix: "Set at least one reader key in Netlify — GEMINI_API_KEY is free at aistudio.google.com/apikey, OCR_SPACE_API_KEY (ocr.space) is the free fallback — and SUPABASE_URL, which it checks every caller's sign-in against. Then redeploy.",
    unknown: NETLIFY_ONLY,
  },
]

function SiteSetup() {
  const [results, setResults] = useState<(boolean | null | undefined)[]>(() => CHECKS.map(() => undefined))
  const run = () => {
    setResults(CHECKS.map(() => undefined))
    CHECKS.forEach((c, i) =>
      c
        .test()
        .catch(() => false)
        .then((r) => setResults((prev) => prev.map((v, j) => (j === i ? r : v)))),
    )
  }
  useEffect(run, [])
  const missing = results.filter((r) => r === false).length
  return (
    <section className="card card-pad">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Site setup</h2>
          <p className="text-sm text-ink-3">Checked live against this deployment. Only admins see this.</p>
        </div>
        <Button size="sm" variant="secondary" className="shrink-0" onClick={run}>
          Check again
        </Button>
      </div>
      {missing > 0 && <p className="mt-3 text-sm text-warn">{missing} thing{missing === 1 ? '' : 's'} to do.</p>}
      <div className="mt-3 divide-y divide-line">
        {CHECKS.map((c, i) => {
          const r = results[i]
          return (
            <div key={c.label} className="flex items-start gap-3 py-3">
              <span
                className={cn(
                  'mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold',
                  r === undefined ? 'bg-surface-3' : r === true ? 'bg-good/20 text-good' : r === false ? 'bg-bad/20 text-bad' : 'bg-warn/20 text-warn',
                )}
                aria-label={r === true ? 'Done' : r === false ? 'Missing' : r === null ? 'Unknown' : 'Checking'}
              >
                {r === undefined ? <Spinner className="size-3.5" /> : r === true ? <Check className="size-3.5" /> : r === false ? <X className="size-3.5" /> : '?'}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{c.label}</p>
                {r === false && (
                  <div className="mt-1.5 flex items-start gap-2 rounded-xl bg-bg-2 p-2.5">
                    <code className="min-w-0 flex-1 text-xs break-words whitespace-pre-wrap text-ink-2">{c.fix}</code>
                    <button
                      type="button"
                      aria-label="Copy"
                      className="shrink-0 text-ink-3 hover:text-ink"
                      onClick={() => navigator.clipboard?.writeText(c.fix).then(() => toast('Copied', 'success'), () => undefined)}
                    >
                      <Copy className="size-4" />
                    </button>
                  </div>
                )}
                {r === null && c.unknown && <p className="mt-0.5 text-xs text-ink-3">{c.unknown}</p>}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
