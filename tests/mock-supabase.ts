/* ---------------------------------------------------------------------------
   An in-memory stand-in for @supabase/supabase-js, for the browser suite and
   for previewing the UI without a database.

   It is aliased in only by `vite build --mode e2e` (vite.config.ts), so it can
   never reach the production bundle. It implements the slice of the client the
   app uses: from(table) with filters/order/range/single, rpc for the admin and
   push functions, and the auth calls. Seeded with ~7 months of realistic data.
   --------------------------------------------------------------------------- */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>

const USER = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'test.expenses@yopmail.com',
  user_metadata: { display_name: 'Asha Rao' },
  app_metadata: {},
  aud: 'authenticated',
  created_at: '2026-01-01T00:00:00Z',
}

/* The clock the seed is built around: the e2e suite pins Date to this too. */
const NOW = (globalThis as any).__E2E_NOW__ ? new Date((globalThis as any).__E2E_NOW__) : new Date()

function iso(d: Date) {
  return new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10)
}

function seed() {
  const rand = mulberry32(42)
  const types = ['Food', 'Groceries', 'Transportation', 'Entertainment', 'Utilities', 'Shopping', 'Healthcare', 'Rent', 'Coffee', 'Other']
  const catalogue: [string, string, number, number][] = [
    ['Food', 'Lunch at office', 180, 320], ['Food', 'Swiggy dinner', 350, 720], ['Food', 'Zomato biryani', 280, 450],
    ['Groceries', 'Blinkit milk + eggs', 120, 260], ['Groceries', 'Zepto vegetables', 180, 420], ['Groceries', 'DMart monthly', 2200, 3800],
    ['Transportation', 'Uber to office', 160, 340], ['Transportation', 'Metro card recharge', 500, 500], ['Transportation', 'Petrol', 1500, 2200],
    ['Entertainment', 'Movie tickets', 450, 900], ['Entertainment', 'Spotify', 119, 119],
    ['Utilities', 'Electricity bill', 1400, 2600], ['Utilities', 'Airtel broadband', 799, 799], ['Utilities', 'Mobile recharge', 299, 299],
    ['Shopping', 'Amazon order', 400, 2600], ['Shopping', 'Myntra shirt', 900, 1600],
    ['Healthcare', 'Apollo pharmacy', 150, 900], ['Coffee', 'Chai', 20, 20], ['Coffee', 'Starbucks', 290, 420], ['Other', 'Haircut', 250, 400],
  ]
  const expenses: Row[] = []
  let id = 1
  const today = iso(NOW)
  for (let back = 200; back >= 0; back--) {
    const d = iso(new Date(NOW.getTime() - back * 86400e3))
    if (d > today) continue
    const n = Math.floor(rand() * 4)
    for (let i = 0; i < n; i++) {
      const [type, note, lo, hi] = catalogue[Math.floor(rand() * catalogue.length)]
      const amount = Math.round(lo + rand() * (hi - lo))
      expenses.push({ id: id++, user_id: USER.id, amount, type, note, date: d, billed: type === 'Transportation' && rand() < 0.4, created_at: `${d}T10:00:00Z`, updated_at: `${d}T10:00:00Z` })
    }
    if (d.endsWith('-01')) expenses.push({ id: id++, user_id: USER.id, amount: 18000, type: 'Rent', note: 'House rent', date: d, billed: false, created_at: `${d}T09:00:00Z`, updated_at: `${d}T09:00:00Z` })
  }
  // Logged by hand each month with no rule: what the recurring suggestion looks for.
  for (const e of expenses.filter((x) => x.note === 'House rent')) expenses.push({ ...e, id: id++, amount: 1200, type: 'Healthcare', note: 'Gym membership', date: e.date.slice(0, 8) + '03' })
  const seeded = expenses.filter((e) => e.date <= today)
  const ym = today.slice(0, 7).split('-').map(Number)
  return {
    expenses: seeded,
    expense_types: types.map((name, i) => ({ id: i + 1, user_id: USER.id, name })),
    user_budgets: [
      { id: 1, user_id: USER.id, budget_year: ym[0], budget_month: ym[1], monthly_billed_budget: 5000, monthly_unbilled_budget: 40000 },
    ],
    user_profiles: [{ user_id: USER.id, email: USER.email, full_name: 'Asha Rao', is_admin: true, requires_password_reset: false, settings: {}, created_at: '2026-01-01T00:00:00Z' }],
    recurring_expenses: [
      { id: 1, user_id: USER.id, amount: 18000, type: 'Rent', note: 'House rent', billed: false, day_of_month: 1, active: true, last_added_year: null, last_added_month: null },
      { id: 2, user_id: USER.id, amount: 799, type: 'Utilities', note: 'Airtel broadband', billed: false, day_of_month: 5, active: true, last_added_year: null, last_added_month: null },
    ],
    captured_expenses: [
      { id: 1, user_id: USER.id, amount: 450, merchant: 'SWIGGY', txn_date: today, source: 'sms', status: 'pending', raw_text: 'Rs.450.00 debited from A/c XX1234 to SWIGGY on ' + today + '. UPI Ref 412345678901', account: 'HDFC ••1234', fingerprint: 'ref:412345678901', expense_id: null, note: null, type: null, created_at: `${today}T08:00:00Z`, resolved_at: null },
      { id: 2, user_id: USER.id, amount: 1299, merchant: 'AMAZON PAY', txn_date: today, source: 'email', status: 'pending', raw_text: 'You have spent Rs 1,299 at AMAZON PAY using your ICICI Bank Credit Card XX4321', account: 'ICICI Card ••4321', fingerprint: 'h:abc', expense_id: null, note: null, type: null, created_at: iso(new Date(NOW.getTime() - 9 * 86400e3)) + 'T07:00:00Z', resolved_at: null },
      { id: 3, user_id: USER.id, amount: 60, merchant: '', txn_date: today, source: 'sms', status: 'pending', raw_text: 'A/C XX1234 debited by Rs 60.00. Avl Bal:867.71', account: 'IndusInd ••1234', fingerprint: 'h:c', expense_id: null, note: null, type: null, created_at: `${today}T06:00:00Z`, resolved_at: null },
      { id: 4, user_id: USER.id, amount: 5099, merchant: 'ICICI card bill', txn_date: today, source: 'sms', status: 'pending', raw_text: 'IndusInd A/C **1234 Debited; INR 5,099.00 Ref-Billpay/433712345678/Credit Card/ICICI Credit c', account: 'IndusInd ••1234', fingerprint: 'h:d', expense_id: null, note: null, type: null, created_at: `${today}T05:00:00Z`, resolved_at: null },
      // Filed before, so the next SWIGGY payment can be saved in one tap.
      { id: 5, user_id: USER.id, amount: 380, merchant: 'SWIGGY', txn_date: '2026-01-05', source: 'sms', status: 'added', raw_text: '', account: 'HDFC ••1234', fingerprint: 'h:e', expense_id: null, note: 'Team dinner', type: 'Food', created_at: '2026-01-05T08:00:00Z', resolved_at: '2026-01-05T09:00:00Z' },
    ],
    capture_keys: [{ user_id: USER.id, key: 'capmockkey0123456789abcdef0123456789', created_at: '2026-01-01T00:00:00Z', last_used_at: null, last_seen: { email: { at: new Date(NOW.getTime() - 9 * 86400e3).toISOString(), result: 'captured' } } }],
    push_subscriptions: [] as Row[],
    app_settings: [{ key: 'allow_signups', enabled: true }, { key: 'invite_only', enabled: false }],
    banned_emails: [] as Row[],
    allowed_emails: [] as Row[],
    admin_audit: [] as Row[],
  } as Record<string, Row[]>
}

function mulberry32(a: number) {
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* Which data to show: ?data=worst | empty | one | many. Kept for the tab, so moving
   between pages does not lose it. Values are the longest the app itself accepts. */
const variant = (() => {
  try {
    const asked = new URLSearchParams(location.search).get('data')
    if (asked) sessionStorage.setItem('mock:data', asked)
    return sessionStorage.getItem('mock:data') ?? 'demo'
  } catch {
    return 'demo'
  }
})()

function vary(s: Record<string, Row[]>) {
  const today = iso(NOW)
  const ym = today.slice(0, 7)
  const base = { user_id: USER.id, billed: false, created_at: `${today}T10:00:00Z`, updated_at: `${today}T10:00:00Z` }
  if (variant === 'empty') {
    for (const t of ['expenses', 'user_budgets', 'recurring_expenses', 'captured_expenses', 'capture_keys', 'expense_types']) s[t] = []
  }
  if (variant === 'one') {
    s.expenses = [{ id: 1, ...base, amount: 1, type: 'Food', note: '', date: today }]
    s.captured_expenses = s.captured_expenses.slice(0, 1)
    s.recurring_expenses = s.recurring_expenses.slice(0, 1)
  }
  if (variant === 'many') {
    const more = Array.from({ length: 3000 }, (_, i) => ({ ...s.expenses[i % s.expenses.length], id: 100_000 + i }))
    s.expenses = [...s.expenses, ...more]
  }
  if (variant === 'worst') {
    const long = 'Benachrichtigungseinstellungen-Versicherung' // one unbreakable word
    const names = [long.slice(0, 40), 'Senior citizens medical and home nursing', '식비와 생활용품 그리고 교통비', 'نور الهدى عبد الرحمن', 'X', '🧑🏽‍💻 Side project']
    s.expense_types.push(...names.map((name, i) => ({ id: 900 + i, user_id: USER.id, name })))
    const notes = [
      'https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved',
      'Paid for ' + 'groceries, vegetables, milk and the monthly cleaning supplies, '.repeat(7).slice(0, 480),
      '<script>alert(1)</script> &amp; **bold**',
      'Đặng Thị Ngọc Hân',
      '',
      'IMG_20250914_183022_HDR_portrait_edited_edited_final_v12.HEIC',
    ]
    names.forEach((type, i) => s.expenses.push({ id: 90_000 + i, ...base, amount: [1_000_000, 999_999.99, 0.01, 123_456.78, 1, 987_654.32][i], type, note: notes[i], date: today, billed: i % 2 === 0 }))
    s.user_budgets = [{ id: 1, user_id: USER.id, budget_year: Number(ym.slice(0, 4)), budget_month: Number(ym.slice(5)), monthly_billed_budget: 1, monthly_unbilled_budget: 99_999_999.99 }]
    s.recurring_expenses.push({ id: 9, user_id: USER.id, amount: 1_000_000, type: names[0], note: notes[1], billed: true, day_of_month: 31, active: true, last_added_year: null, last_added_month: null })
    Object.assign(s.captured_expenses[0], { amount: 999_999.99, merchant: 'BARTHOLOMEWFITZGERALDNORTHWINDINDUSTRIESHOLDINGSPRIVATELTD', account: 'Jammu and Kashmir Grameen Bank Card ••4321', raw_text: notes[0] + ' ' + notes[1] })
    Object.assign(s.captured_expenses[1], { amount: 0.01, merchant: 'J' })
    s.user_profiles[0].full_name = 'Aleksandra Wiśniewska-Kowalczyk Montgomery de la Cruz III'
    USER.user_metadata.display_name = s.user_profiles[0].full_name
    s.user_profiles.push({ user_id: 'u2', email: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com', full_name: 'Seán O\'Brien-Ó Súilleabháin', is_admin: false, requires_password_reset: true, settings: {}, created_at: '2026-01-01T00:00:00Z' }, { user_id: 'u3', email: 'a@b.test', full_name: null, is_admin: false, requires_password_reset: false, settings: {}, created_at: '2026-01-01T00:00:00Z' })
    s.banned_emails.push({ email: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com', reason: notes[0], created_at: `${today}T10:00:00Z` })
  }
  return s
}

const state = vary(seed())
;(globalThis as any).__mockState = state
let nextId = 10_000
let signedIn = (() => {
  try {
    return sessionStorage.getItem('mock:signedin') === '1'
  } catch {
    return false
  }
})()
const listeners = new Set<(event: string, session: any) => void>()
const session = () => (signedIn ? { access_token: 'mock-token', refresh_token: 'mock', user: USER, expires_at: 9999999999 } : null)
const emit = (event: string) => listeners.forEach((l) => setTimeout(() => l(event, session()), 0))

const ok = (data: any) => ({ data, error: null })
const fail = (message: string) => ({ data: null, error: { message } })
const cmp = (a: any, b: any) => (a < b ? -1 : a > b ? 1 : 0)

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = []
  const orders: { col: string; asc: boolean }[] = []
  let mode: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select'
  let payload: any = null
  let opts: any = {}
  let range: [number, number] | null = null
  let limit: number | null = null
  let single: 'single' | 'maybe' | null = null
  let returning = false

  const run = () => {
    if (!(table in state)) return fail(`relation "public.${table}" does not exist`)
    const rows = state[table]
    if (mode === 'insert' || mode === 'upsert') {
      const list = (Array.isArray(payload) ? payload : [payload]).map((r: Row) => ({ ...r }))
      const out: Row[] = []
      for (const r of list) {
        if (mode === 'upsert' && opts.onConflict) {
          const keys = String(opts.onConflict).split(',')
          const hit = rows.find((x) => keys.every((k) => String(x[k]) === String(r[k])))
          if (hit) {
            Object.assign(hit, r)
            out.push(hit)
            continue
          }
        }
        if (table === 'expenses' && !(Number(r.amount) > 0 && Number(r.amount) <= 1_000_000)) return fail('new row violates check constraint "expenses_amount_check"')
        const row = { id: nextId++, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...r }
        rows.unshift(row)
        out.push(row)
      }
      return finish(out)
    }
    let hit = rows.filter((r) => filters.every((f) => f(r)))
    if (mode === 'delete') {
      state[table] = rows.filter((r) => !hit.includes(r))
      return finish(hit)
    }
    if (mode === 'update') {
      hit.forEach((r) => Object.assign(r, payload))
      return finish(hit)
    }
    for (const o of [...orders].reverse()) hit = [...hit].sort((a, b) => (o.asc ? 1 : -1) * cmp(a[o.col], b[o.col]))
    if (range) hit = hit.slice(range[0], range[1] + 1)
    if (limit !== null) hit = hit.slice(0, limit)
    return finish(hit)
  }
  const finish = (rows: Row[]) => {
    const copy = rows.map((r) => ({ ...r }))
    if (single === 'single') return copy.length === 1 ? ok(copy[0]) : fail('JSON object requested, multiple (or no) rows returned')
    if (single === 'maybe') return ok(copy[0] ?? null)
    if (mode !== 'select' && !returning) return ok(null)
    return ok(copy)
  }

  const api: any = {
    select() {
      if (mode !== 'select') returning = true
      return api
    },
    insert(p: any) { mode = 'insert'; payload = p; return api },
    update(p: any) { mode = 'update'; payload = p; return api },
    delete() { mode = 'delete'; return api },
    upsert(p: any, o: any) { mode = 'upsert'; payload = p; opts = o ?? {}; return api },
    eq(c: string, v: any) { filters.push((r) => String(r[c]) === String(v)); return api },
    neq(c: string, v: any) { filters.push((r) => String(r[c]) !== String(v)); return api },
    gt(c: string, v: any) { filters.push((r) => r[c] > v); return api },
    gte(c: string, v: any) { filters.push((r) => r[c] >= v); return api },
    lt(c: string, v: any) { filters.push((r) => r[c] < v); return api },
    lte(c: string, v: any) { filters.push((r) => r[c] <= v); return api },
    in(c: string, v: any[]) { filters.push((r) => v.map(String).includes(String(r[c]))); return api },
    is(c: string, v: any) { filters.push((r) => (r[c] ?? null) === v); return api },
    ilike(c: string, v: string) {
      const re = new RegExp('^' + v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i')
      filters.push((r) => re.test(String(r[c] ?? '')))
      return api
    },
    or() { return api },
    order(c: string, o: any) { orders.push({ col: c, asc: o?.ascending !== false }); return api },
    range(a: number, b: number) { range = [a, b]; return api },
    limit(n: number) { limit = n; return api },
    single() { single = 'single'; return api },
    maybeSingle() { single = 'maybe'; return api },
    then(res: any, rej: any) {
      return new Promise((r) => setTimeout(() => r(run()), 15)).then(res, rej)
    },
  }
  return api
}

function rpc(name: string, args: Row = {}) {
  const spend = (uid: string) => state.expenses.filter((e) => e.user_id === uid).reduce((s, e) => s + Number(e.amount), 0)
  const fns: Record<string, () => any> = {
    save_push_subscription: () => {
      state.push_subscriptions.push({ user_id: USER.id, endpoint: args.p_endpoint })
      return null
    },
    remove_push_subscription: () => {
      state.push_subscriptions = state.push_subscriptions.filter((s) => s.endpoint !== args.p_endpoint)
      return null
    },
    admin_stats: () => ({ users: state.user_profiles.length, admins: 1, expenses: state.expenses.length, spend: spend(USER.id), banned: state.banned_emails.length, signups_open: true, invite_only: false }),
    admin_users: () =>
      state.user_profiles.map((p) => ({ user_id: p.user_id, email: p.email, full_name: p.full_name, is_admin: p.is_admin, created_at: p.created_at, banned: false, expenses: state.expenses.length, spend: spend(p.user_id), last_expense: state.expenses[0]?.date })),
    admin_user_detail: () => ({
      profile: state.user_profiles[0],
      totals: { spend: spend(USER.id), count: state.expenses.length },
      types: [],
      budgets: [],
      expenses: state.expenses.slice(0, args.p_limit ?? 50),
    }),
    admin_lists: () => ({ banned: state.banned_emails, allowed: state.allowed_emails, settings: state.app_settings }),
    admin_audit_log: () => state.admin_audit,
    admin_set_setting: () => null,
    admin_allow_email: () => null,
    admin_disallow_email: () => null,
    admin_set_profile: () => null,
  }
  return new Promise((r) => setTimeout(() => r(fns[name] ? ok(fns[name]()) : fail(`Could not find the function public.${name} in the schema cache`)), 15))
}

export function createClient() {
  return {
    from: query,
    rpc,
    channel: () => ({ on: () => ({ subscribe: () => ({}) }), subscribe: () => ({}) }),
    removeChannel: () => undefined,
    auth: {
      getSession: async () => ok({ session: session() }),
      getUser: async () => ok({ user: signedIn ? USER : null }),
      onAuthStateChange(cb: (event: string, s: any) => void) {
        listeners.add(cb)
        setTimeout(() => cb('INITIAL_SESSION', session()), 0)
        return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } }
      },
      async signInWithPassword({ email, password }: { email: string; password: string }) {
        if (email !== USER.email || password !== '123456') return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } }
        signedIn = true
        try {
          sessionStorage.setItem('mock:signedin', '1')
        } catch { /* ignore */ }
        emit('SIGNED_IN')
        return ok({ user: USER, session: session() })
      },
      async signOut() {
        signedIn = false
        try {
          sessionStorage.removeItem('mock:signedin')
        } catch { /* ignore */ }
        emit('SIGNED_OUT')
        return { error: null }
      },
      async signUp() { return ok({ user: { ...USER, id: 'new' }, session: null }) },
      async resetPasswordForEmail() { return ok({}) },
      async updateUser(p: any) {
        if (p?.data) Object.assign(USER.user_metadata, p.data)
        emit('USER_UPDATED')
        return ok({ user: USER })
      },
      async verifyOtp() { return ok({}) },
    },
  }
}
