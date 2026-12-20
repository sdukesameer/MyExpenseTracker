/* ---------------------------------------------------------------------------
   Admin

   Two halves, split by what each needs:
     • Reads and profile edits go straight to Supabase through the admin_*
       functions in supabase/admin.sql, with the admin's own token. Those are
       security definer and re-check et.is_admin on their first line.
     • Anything touching Supabase's own auth tables — blocking, creating,
       deleting, reset links, acting as somebody — needs the service_role key,
       which never reaches a browser. Those POST to /.netlify/functions/admin.

   The route only exists for an account with user_profiles.is_admin, but that
   is not the security boundary: every function and endpoint re-checks it.
   --------------------------------------------------------------------------- */

import { useEffect, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, ExternalLink, Search, UserPlus, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { toast } from '@/lib/toast'
import { confirmDialog } from '@/lib/confirm'
import { formatDate, splitISO } from '@/lib/dates'
import { money, moneyShort } from '@/lib/money'
import { cn } from '@/lib/cn'
import { Button, Empty, Field, Notice, Segmented, Sheet, Spinner, Switch, TypeBadge } from '@/components/ui'

const ADMIN_FN_URL = '/.netlify/functions/admin'

/* -------------------------------- calls ---------------------------------- */

async function adminCall(action: string, payload: Record<string, unknown> = {}) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Your session has expired — sign in again.')
  const res = await fetch(ADMIN_FN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ action, ...payload }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || 'That did not work.')
  return body as { message?: string; link?: string }
}

async function adminRpc<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw new Error(error.message)
  return data as T
}

const adminDate = (v?: string | null) => {
  const iso = String(v ?? '').slice(0, 10)
  return splitISO(iso) ? formatDate(iso) : '—'
}

/* -------------------------------- types ---------------------------------- */

interface Stats {
  users: number
  admins: number
  banned: number
  expenses: number
  spend: number
  expenses_30d?: number
  new_users_30d?: number
  signups_enabled?: boolean
  invite_only?: boolean
}
interface Person {
  user_id: string
  email: string | null
  full_name: string | null
  is_admin: boolean
  banned: boolean
  expenses: number
  spend: number
}
interface Detail {
  profile: { user_id: string; email?: string; full_name?: string; is_admin?: boolean; created_at?: string }
  totals: { count?: number; spend?: number; billed?: number; unbilled?: number; first?: string; last?: string }
  types: { name: string; total: number }[]
  expenses: { id: number; amount: number; note: string | null; type: string; date: string }[]
}
interface Lists {
  banned: { email: string; reason: string | null; at: string; has_account: boolean }[]
  allowed: { email: string; note: string | null; at: string; signed_up: boolean }[]
}
interface AuditRow {
  id?: number
  at: string
  action: string
  actor_email: string | null
  target_email: string | null
  detail: Record<string, unknown> | null
}

type Tab = 'people' | 'access' | 'audit'

export default function Admin() {
  const [tab, setTab] = useState<Tab>('people')
  return (
    <div className="space-y-5">
      <Segmented
        value={tab}
        onChange={setTab}
        className="w-full sm:w-auto"
        options={[
          { value: 'people', label: 'People' },
          { value: 'access', label: 'Access' },
          { value: 'audit', label: 'Audit log' },
        ]}
      />
      {tab === 'people' && <People />}
      {tab === 'access' && <Access />}
      {tab === 'audit' && <Audit />}
    </div>
  )
}

/** The three ways this fails on a fresh install look alike; each has a different fix. */
function Failure({ error }: { error: unknown }) {
  const { user } = useAuth()
  const message = (error as Error)?.message ?? String(error)
  let hint: ReactNode = null
  if (/schema cache|does not exist|42883/i.test(message)) hint = <>The admin functions are not in the database yet. Run <code>./scripts/db apply admin</code>, or apply supabase/admin.sql in the SQL editor.</>
  else if (/not an administrator/i.test(message))
    hint = (
      <>
        The migration is applied but this account lacks the flag. In the SQL editor: <code>select public.grant_admin('{user?.email}');</code>
      </>
    )
  else if (/failed to fetch|networkerror|load failed/i.test(message)) hint = 'Could not reach the database. If the app goes through a proxy, check that it forwards /rest/v1/rpc/.'
  return (
    <Notice tone="bad">
      <strong>{message}</strong>
      {hint && <p className="mt-1">{hint}</p>}
    </Notice>
  )
}

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-3.5">
      <p className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{label}</p>
      <p className="num mt-0.5 font-display text-2xl font-semibold">{value}</p>
      {sub && <p className="truncate text-xs text-ink-3">{sub}</p>}
    </div>
  )
}

function Tag({ children, tone }: { children: ReactNode; tone: 'brand' | 'bad' | 'muted' | 'good' }) {
  const t = { brand: 'bg-brand/15 text-brand-ink', bad: 'bg-bad/15 text-bad', muted: 'bg-surface-3 text-ink-3', good: 'bg-good/15 text-good' }[tone]
  return <span className={cn('rounded-md px-1.5 py-px text-[10px] font-bold tracking-wide', t)}>{children}</span>
}

/* -------------------------------- people --------------------------------- */

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

function People() {
  const [search, setSearch] = useState('')
  const term = useDebounced(search.trim())
  const [open, setOpen] = useState<string | null>(null)
  const stats = useQuery({ queryKey: ['admin', 'stats'], queryFn: () => adminRpc<Stats>('admin_stats') })
  const people = useQuery({ queryKey: ['admin', 'users', term], queryFn: () => adminRpc<Person[]>('admin_users', { p_search: term, p_limit: 200 }) })

  if (stats.error) return <Failure error={stats.error} />
  const s = stats.data
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {s ? (
          <>
            <Stat label="People" value={s.users} sub={`${s.admins} admin${s.admins === 1 ? '' : 's'}`} />
            <Stat label="Expenses" value={s.expenses} sub={<span className="money">{moneyShort(s.spend)} all time</span>} />
            <Stat label="Last 30 days" value={s.expenses_30d ?? '—'} sub={s.new_users_30d !== undefined ? `${s.new_users_30d} new ${s.new_users_30d === 1 ? 'person' : 'people'}` : undefined} />
            <Stat label="Blocked" value={s.banned} sub={s.invite_only ? 'invite only' : s.signups_enabled === false ? 'signups closed' : 'signups open'} />
          </>
        ) : (
          [0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-24" />)
        )}
      </div>

      <section className="card card-pad">
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-3" />
          <input className="field pl-10" placeholder="Search by name or email…" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" />
        </label>
        <div className="mt-3 -mx-2">
          {people.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Spinner />
            </div>
          ) : people.error ? (
            <div className="px-2">
              <Failure error={people.error} />
            </div>
          ) : !people.data?.length ? (
            <Empty title="Nobody matches that" />
          ) : (
            people.data.map((p) => {
              const name = p.full_name || (p.email ?? '').split('@')[0] || 'Someone'
              return (
                <button key={p.user_id} type="button" onClick={() => setOpen(p.user_id)} className="flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left hover:bg-surface-2">
                  <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-surface-3 font-semibold text-ink-2">{name.charAt(0).toUpperCase()}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate font-medium">
                      {name}
                      {p.is_admin && <Tag tone="brand">ADMIN</Tag>}
                      {p.banned && <Tag tone="bad">BLOCKED</Tag>}
                    </span>
                    <span className="block truncate text-xs text-ink-3">{p.email || 'no address'}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="money num block text-sm font-semibold">{moneyShort(p.spend || 0)}</span>
                    <span className="block text-xs text-ink-3">
                      {p.expenses} expense{Number(p.expenses) === 1 ? '' : 's'}
                    </span>
                  </span>
                </button>
              )
            })
          )}
        </div>
      </section>
      <PersonSheet id={open} listed={people.data?.find((p) => p.user_id === open)} onClose={() => setOpen(null)} />
    </div>
  )
}

function PersonSheet({ id, listed, onClose }: { id: string | null; listed?: Person; onClose: () => void }) {
  const { user } = useAuth()
  const qc = useQueryClient()
  const detail = useQuery({
    queryKey: ['admin', 'detail', id],
    queryFn: () => adminRpc<Detail>('admin_user_detail', { p_user: id, p_limit: 100 }),
    enabled: !!id,
  })
  const [link, setLink] = useState<{ title: string; link: string; blurb: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [ask, setAsk] = useState<null | 'ban' | 'delete'>(null)
  const [text, setText] = useState('')

  const p = detail.data?.profile
  const t = detail.data?.totals ?? {}
  const email = p?.email ?? listed?.email ?? ''
  const isSelf = !!p && p.user_id === user?.id
  const name = p?.full_name || listed?.full_name || email.split('@')[0] || 'Someone'

  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] })
  const run = async (label: string, fn: () => Promise<{ message?: string; link?: string } | void>, after?: (r: { message?: string; link?: string } | void) => void) => {
    setBusy(label)
    try {
      const r = await fn()
      if (after) after(r)
      else if (r && r.message) toast(r.message, 'success')
      await refresh()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }

  const close = () => {
    setLink(null)
    setAsk(null)
    onClose()
  }
  const count = detail.data?.expenses.length ?? 0

  return (
    <Sheet open={!!id} onClose={close} size="lg" title={name} subtitle={p ? `${email} · joined ${adminDate(p.created_at)}` : email}>
      {detail.isLoading ? (
        <div className="grid h-40 place-items-center">
          <Spinner />
        </div>
      ) : detail.error ? (
        <Failure error={detail.error} />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Spend" value={<span className="money text-lg">{moneyShort(t.spend ?? 0)}</span>} sub={`${t.count ?? 0} expense${Number(t.count) === 1 ? '' : 's'}`} />
            <Stat label="Billed" value={<span className="money text-lg">{moneyShort(t.billed ?? 0)}</span>} sub={<span className="money">{moneyShort(t.unbilled ?? 0)} unbilled</span>} />
            <Stat label="Active" value={<span className="text-base">{adminDate(t.first)}</span>} sub={`to ${adminDate(t.last)}`} />
          </div>

          {link && (
            <div className="rounded-2xl border border-brand/30 bg-brand/10 p-3.5">
              <div className="flex items-start gap-2">
                <p className="flex-1 font-semibold">{link.title}</p>
                <button type="button" aria-label="Dismiss" onClick={() => setLink(null)} className="text-ink-3 hover:text-ink">
                  <X className="size-4" />
                </button>
              </div>
              <p className="mt-0.5 text-sm text-ink-2">{link.blurb}</p>
              <input className="field mt-2 text-xs" readOnly value={link.link} onFocus={(e) => e.currentTarget.select()} />
              <div className="mt-2 flex gap-2">
                <Button size="sm" icon={<Copy className="size-4" />} onClick={() => navigator.clipboard?.writeText(link.link).then(() => toast('Link copied', 'success'), () => toast('Copy it from the box', 'warning'))}>
                  Copy link
                </Button>
                <a href={link.link} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-2xl border border-line-strong bg-surface-2 px-3 text-sm font-semibold hover:bg-surface-3">
                  <ExternalLink className="size-4" /> Open it
                </a>
              </div>
            </div>
          )}

          {!!detail.data?.types.length && (
            <div className="flex flex-wrap gap-1.5">
              {detail.data.types.map((ty) => (
                <span key={ty.name} className="inline-flex items-center gap-1">
                  <TypeBadge name={`${ty.name} · ${moneyShort(ty.total)}`} />
                </span>
              ))}
            </div>
          )}

          <div>
            <p className="label flex justify-between">
              Their expense log <span className="normal-case">{!count ? 'nothing yet' : count >= 100 ? '100 most recent' : `${count} entr${count === 1 ? 'y' : 'ies'}`}</span>
            </p>
            <p className="mb-2 text-xs text-ink-3">Read-only: an admin can look, not quietly rewrite.</p>
            <div className="max-h-72 divide-y divide-line overflow-y-auto rounded-2xl border border-line">
              {detail.data?.expenses.map((e) => (
                <div key={e.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{e.note || 'No description'}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
                      <TypeBadge name={e.type} /> {formatDate(e.date)}
                    </span>
                  </span>
                  <span className="money num shrink-0 font-semibold">{money(e.amount)}</span>
                </div>
              ))}
              {!count && <p className="p-4 text-center text-sm text-ink-3">Nothing logged yet.</p>}
            </div>
          </div>

          <div>
            <p className="label">Actions</p>
            {isSelf ? (
              <Notice>This is your own account. Blocking, deleting and acting as yourself are all refused.</Notice>
            ) : ask ? (
              <div className="space-y-3 rounded-2xl border border-bad/30 bg-bad/5 p-3.5">
                {ask === 'ban' ? (
                  <>
                    <p className="text-sm">
                      <strong>Block {email}?</strong> They are signed out everywhere, cannot sign in, and cannot register again with this address.
                    </p>
                    <Field label="Reason (optional)">
                      <input className="field" value={text} onChange={(e) => setText(e.target.value)} maxLength={200} />
                    </Field>
                  </>
                ) : (
                  <>
                    <p className="text-sm">
                      <strong>Delete {email}?</strong> Every expense, type and budget of theirs goes with it. This cannot be undone.
                    </p>
                    <Field label="Type the address to confirm">
                      <input className="field" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
                    </Field>
                  </>
                )}
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setAsk(null)}>
                    Cancel
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    loading={busy === ask}
                    disabled={ask === 'delete' && text.trim().toLowerCase() !== email.toLowerCase()}
                    onClick={() =>
                      ask === 'ban'
                        ? run('ban', () => adminCall('ban', { email, reason: text.trim() || undefined }), (r) => {
                            toast(r?.message ?? 'Blocked', 'success')
                            setAsk(null)
                          })
                        : run('delete', () => adminCall('delete-user', { email }), (r) => {
                            toast(r?.message ?? 'Deleted', 'success')
                            close()
                          })
                    }
                  >
                    {ask === 'ban' ? 'Block' : 'Delete for good'}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={busy === 'admin'}
                  onClick={async () => {
                    const make = !p?.is_admin
                    if (!(await confirmDialog({ title: make ? 'Give this account admin rights?' : 'Remove admin rights?', confirmLabel: make ? 'Make admin' : 'Remove' }))) return
                    void run('admin', () => adminRpc('admin_set_profile', { p_user: id, p_is_admin: make }).then(() => ({ message: make ? 'They are an admin now' : 'Admin rights removed' })))
                  }}
                >
                  {p?.is_admin ? 'Remove admin' : 'Make admin'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={busy === 'act'}
                  onClick={async () => {
                    const ok = await confirmDialog({
                      title: `Sign in as ${email}?`,
                      message: 'Opening the link replaces YOUR session in that browser with theirs. You will be them until you sign out. It is recorded in the audit log.',
                      confirmLabel: 'Make the link',
                    })
                    if (ok)
                      void run('act', () => adminCall('act-as', { email }), (r) =>
                        r?.link && setLink({ title: `Sign in as ${email}`, link: r.link, blurb: 'Opening this replaces your own session in whichever browser opens it. Single use, and it is in the audit log.' }),
                      )
                  }}
                >
                  Sign in as them
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={busy === 'reset'}
                  onClick={() =>
                    run('reset', () => adminCall('reset-password', { email }), (r) =>
                      r?.link && setLink({ title: `Password reset link for ${email}`, link: r.link, blurb: 'Single use, and it expires. Send it to them yourself — it is not emailed.' }),
                    )
                  }
                >
                  Password reset link
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={busy === 'signout'}
                  onClick={async () => {
                    if (await confirmDialog({ title: `Sign ${email} out on every device?`, confirmLabel: 'Sign out' })) void run('signout', () => adminCall('sign-out-everywhere', { email }))
                  }}
                >
                  Sign out everywhere
                </Button>
                {listed?.banned ? (
                  <Button
                    size="sm"
                    variant="soft"
                    loading={busy === 'unban'}
                    onClick={async () => {
                      if (await confirmDialog({ title: `Unblock ${email}?`, message: 'They will be able to sign in again.', confirmLabel: 'Unblock' })) void run('unban', () => adminCall('unban', { email }))
                    }}
                  >
                    Unblock
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      setText('')
                      setAsk('ban')
                    }}
                  >
                    Block
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    setText('')
                    setAsk('delete')
                  }}
                >
                  Delete account
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </Sheet>
  )
}

/* -------------------------------- access --------------------------------- */

function Access() {
  const qc = useQueryClient()
  const stats = useQuery({ queryKey: ['admin', 'stats'], queryFn: () => adminRpc<Stats>('admin_stats') })
  const lists = useQuery({ queryKey: ['admin', 'lists'], queryFn: () => adminRpc<Lists>('admin_lists') })
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const refresh = () => qc.invalidateQueries({ queryKey: ['admin'] })
  const run = async (label: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(label)
    try {
      const r = (await fn()) as { message?: string } | null
      toast(r?.message ?? ok ?? 'Saved', 'success')
      await refresh()
      return true
    } catch (e) {
      toast((e as Error).message, 'error')
      return false
    } finally {
      setBusy(null)
    }
  }
  const address = () => {
    const v = email.trim().toLowerCase()
    if (!v) toast('Type an email address first', 'error')
    return v
  }
  const reset = () => {
    setEmail('')
    setName('')
    setPassword('')
  }

  if (stats.error) return <Failure error={stats.error} />
  const s = stats.data
  return (
    <div className="space-y-5">
      <section className="card card-pad">
        <h2 className="text-lg font-semibold">Who may sign up</h2>
        <div className="mt-3 divide-y divide-line">
          <Row title="Allow new accounts" text="Off, and nobody can register at all. Existing accounts are unaffected, and you can still create one below.">
            <Switch
              checked={s?.signups_enabled !== false}
              disabled={!s}
              label="Allow new accounts"
              onChange={(v) => run('signups', () => adminRpc('admin_set_setting', { p_key: 'signups_enabled', p_enabled: v }), 'Saved')}
            />
          </Row>
          <Row title="Invite only" text="On, and only addresses on the allow list may register. Anyone you create or invite is added automatically.">
            <Switch checked={!!s?.invite_only} disabled={!s} label="Invite only" onChange={(v) => run('invite', () => adminRpc('admin_set_setting', { p_key: 'invite_only', p_enabled: v }), 'Saved')} />
          </Row>
        </div>
      </section>

      <section className="card card-pad">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <UserPlus className="size-5" /> Add somebody
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Email">
            <input className="field" type="email" inputMode="email" autoComplete="off" placeholder="them@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Name or note (optional)">
            <input className="field" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Password (to create outright)" hint="8+ characters; the address is created already confirmed." className="sm:col-span-2">
            <input className="field" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            size="sm"
            loading={busy === 'create'}
            onClick={async () => {
              const e = address()
              if (!e) return
              if (password.length < 8) return toast('Give them a password of at least 8 characters', 'error')
              if (await run('create', () => adminCall('create-user', { email: e, password, full_name: name.trim() }))) reset()
            }}
          >
            Create account
          </Button>
          <Button
            size="sm"
            variant="secondary"
            loading={busy === 'inviteu'}
            onClick={async () => {
              const e = address()
              if (e && (await run('inviteu', () => adminCall('invite-user', { email: e })))) reset()
            }}
          >
            Email an invite
          </Button>
          <Button
            size="sm"
            variant="secondary"
            loading={busy === 'allow'}
            onClick={async () => {
              const e = address()
              if (e && (await run('allow', () => adminRpc('admin_allow_email', { p_email: e, p_note: name.trim() || null }), 'Added to the allow list'))) reset()
            }}
          >
            Allow only
          </Button>
        </div>
        <p className="mt-3 text-xs text-ink-3">Invite emails them a link — Supabase caps that sharply on the free tier. Allow only adds them to the list without creating anything.</p>
      </section>

      <section className="card card-pad">
        <h2 className="text-lg font-semibold">
          Blocked <span className="text-ink-3">{lists.data?.banned.length ?? ''}</span>
        </h2>
        {lists.error ? (
          <Failure error={lists.error} />
        ) : (
          <div className="mt-2 divide-y divide-line">
            {lists.data?.banned.map((b) => (
              <Row
                key={b.email}
                title={
                  <span className="flex items-center gap-1.5">
                    {b.email} {!b.has_account && <Tag tone="muted">NO ACCOUNT</Tag>}
                  </span>
                }
                text={`${b.reason || 'no reason given'} · ${adminDate(b.at)}`}
              >
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    if (await confirmDialog({ title: `Unblock ${b.email}?`, confirmLabel: 'Unblock' })) void run('unban', () => adminCall('unban', { email: b.email }))
                  }}
                >
                  Unblock
                </Button>
              </Row>
            ))}
            {lists.data && !lists.data.banned.length && <p className="py-3 text-sm text-ink-3">Nobody is blocked.</p>}
          </div>
        )}
      </section>

      <section className="card card-pad">
        <h2 className="text-lg font-semibold">
          Allow list <span className="text-ink-3">{lists.data?.allowed.length ?? ''}</span>
        </h2>
        <div className="mt-2 divide-y divide-line">
          {lists.data?.allowed.map((a) => (
            <Row
              key={a.email}
              title={
                <span className="flex items-center gap-1.5">
                  {a.email} {a.signed_up && <Tag tone="good">SIGNED UP</Tag>}
                </span>
              }
              text={`${a.note || 'no note'} · ${adminDate(a.at)}`}
            >
              <Button
                size="sm"
                variant="secondary"
                onClick={async () => {
                  if (await confirmDialog({ title: `Remove ${a.email} from the allow list?`, confirmLabel: 'Remove' })) void run('disallow', () => adminRpc('admin_disallow_email', { p_email: a.email }), 'Removed')
                }}
              >
                Remove
              </Button>
            </Row>
          ))}
          {lists.data && !lists.data.allowed.length && <p className="py-3 text-sm text-ink-3">Empty. With invite only on, that means nobody new can register.</p>}
        </div>
      </section>
    </div>
  )
}

function Row({ title, text, children }: { title: ReactNode; text?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{title}</div>
        {text && <p className="mt-0.5 text-sm text-ink-3">{text}</p>}
      </div>
      {children}
    </div>
  )
}

/* -------------------------------- audit ---------------------------------- */

const ACTION_LABELS: Record<string, string> = {
  banned: 'blocked',
  unbanned: 'unblocked',
  user_created: 'created',
  user_invited: 'invited',
  user_deleted: 'deleted',
  password_reset_link: 'made a reset link for',
  sessions_revoked: 'signed out',
  acted_as: 'signed in as',
  profile_edited: 'edited',
  setting_changed: 'changed a setting',
  email_allowed: 'allowed',
  email_disallowed: 'removed from the allow list',
}

function Audit() {
  const q = useQuery({ queryKey: ['admin', 'audit'], queryFn: () => adminRpc<AuditRow[]>('admin_audit_log', { p_limit: 300 }) })
  if (q.isLoading)
    return (
      <div className="grid h-40 place-items-center">
        <Spinner />
      </div>
    )
  if (q.error) return <Failure error={q.error} />
  const rows = q.data ?? []
  if (!rows.length) return <Empty icon="📋" title="Nothing has been done yet">Every admin action lands here, append-only.</Empty>
  return (
    <section className="card card-pad">
      <p className="text-sm text-ink-3">Append-only, newest first. Signing in as somebody is recorded whether or not the link is ever opened.</p>
      <div className="mt-2 divide-y divide-line">
        {rows.map((r, i) => {
          const detail = r.detail
            ? Object.entries(r.detail)
                .filter(([, v]) => v !== null && v !== undefined)
                .map(([k, v]) => `${k}: ${String(v)}`)
                .join(' · ')
            : ''
          return (
            <div key={r.id ?? i} className="flex items-start gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p>
                  <strong>{r.actor_email || 'someone'}</strong> <span className="text-ink-2">{ACTION_LABELS[r.action] ?? r.action}</span> {r.target_email}
                </p>
                {detail && <p className="mt-0.5 truncate text-xs text-ink-3">{detail}</p>}
              </div>
              <span className="shrink-0 text-xs text-ink-3">{adminDate(r.at)}</span>
            </div>
          )
        })}
      </div>
    </section>
  )
}

