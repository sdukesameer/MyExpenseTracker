import { useEffect, useState, type FormEvent } from 'react'
import { BellRing, Mic, ScanLine, PencilLine, WifiOff } from 'lucide-react'
import { supabase, trustedOrigins, errorMessage } from '@/lib/supabase'
import { DEFAULT_TYPES, DEMO_ACCOUNT } from '@/lib/config'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { toast } from '@/lib/toast'
import { Button, Field, Notice } from '@/components/ui'
import { Logo } from '@/components/Logo'

type Mode = 'signin' | 'signup' | 'forgot'

const FEATURES = [
  { icon: PencilLine, title: 'Two-tap logging', text: '“450 swiggy” is an expense. Your own history guesses the type.' },
  { icon: Mic, title: 'Say it', text: '“Four fifty lunch” — spoken amounts read the way you say them' },
  { icon: ScanLine, title: 'Scan an order', text: 'Blinkit, Zepto, Swiggy screenshots become itemised notes' },
  { icon: BellRing, title: 'Bank alerts in', text: 'Forward payment SMS or email; each one waits for a note' },
  { icon: WifiOff, title: 'Works offline', text: 'Install it, add with no signal, it syncs when you are back' },
]

export function AuthScreen() {
  const [mode, setMode] = useState<Mode>('signin')
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="hidden flex-col justify-between gap-10 border-r border-line bg-bg-2 p-12 lg:flex">
        <div className="flex items-center gap-3">
          <Logo className="size-11" />
          <span className="font-display text-2xl font-medium">Expenses</span>
        </div>
        <div className="max-w-lg">
          <h1 className="font-display text-5xl leading-[1.08] font-medium -tracking-[0.02em]">
            Know where the month went, before it has gone
          </h1>
          <div className="passbook mt-10">
            {FEATURES.map(({ icon: Icon, title, text }, i) => (
              <div key={title} className={cn('flex gap-4 px-5 py-4', i > 0 && 'rule-t')}>
                <span className="mt-0.5 shrink-0 text-ink-2">
                  <Icon className="size-4.5" />
                </span>
                <div>
                  <p className="font-medium">{title}</p>
                  <p className="text-sm text-ink-2">{text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="text-xs text-ink-3">Your data stays in your own account, protected by row-level security</p>
      </section>

      <section className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm animate-rise">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <Logo className="size-11" />
            <span className="font-display text-2xl font-medium">Expenses</span>
          </div>
          {mode === 'signin' && <SignIn onMode={setMode} />}
          {mode === 'signup' && <SignUp onMode={setMode} />}
          {mode === 'forgot' && <Forgot onMode={setMode} />}
        </div>
      </section>
    </div>
  )
}

function SignIn({ onMode }: { onMode: (m: Mode) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState<'form' | 'demo' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const go = async (creds: { email: string; password: string }, which: 'form' | 'demo') => {
    setBusy(which)
    setError(null)
    const { error } = await supabase.auth.signInWithPassword(creds)
    setBusy(null)
    if (error) setError(error.message)
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void go({ email: email.trim(), password }, 'form')
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <h2 className="text-3xl font-medium">Sign in</h2>
        <p className="mt-1 text-sm text-ink-3">Pick up where you left off</p>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      <Field label="Email">
        <input className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
      </Field>
      <Field label="Password">
        <input className="field" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <div className="flex justify-end">
        <button type="button" className="text-sm font-medium text-brand-ink hover:underline" onClick={() => onMode('forgot')}>
          Forgot password?
        </button>
      </div>
      <Button type="submit" size="lg" className="w-full" loading={busy === 'form'}>
        Sign in
      </Button>
      <Button variant="secondary" className="w-full" loading={busy === 'demo'} onClick={() => go(DEMO_ACCOUNT, 'demo')}>
        Try the demo account
      </Button>
      <p className="pt-2 text-center text-sm text-ink-3">
        New here?{' '}
        <button type="button" className="font-medium text-brand-ink hover:underline" onClick={() => onMode('signup')}>
          Create an account
        </button>
      </p>
    </form>
  )
}

function SignUp({ onMode }: { onMode: (m: Mode) => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (password !== confirm) return setError('The passwords do not match')
    if (password.length < 8) return setError('Use at least 8 characters')
    setBusy(true)
    const clean = name.trim()
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { display_name: clean, name: clean, full_name: clean }, emailRedirectTo: window.location.origin },
    })
    if (!error && data.user && data.session) {
      // Only possible when signed straight in (no email confirmation): seed the starter types.
      await supabase.from('expense_types').insert(DEFAULT_TYPES.map((n) => ({ user_id: data.user!.id, name: n })))
    }
    setBusy(false)
    if (error) return setError(error.message)
    setDone(true)
  }

  if (done)
    return (
      <div className="space-y-4">
        <h2 className="text-3xl font-medium">Check your email</h2>
        <p className="text-ink-2">We sent a confirmation link to {email}. Open it on this device and you will be signed in.</p>
        <Button variant="secondary" className="w-full" onClick={() => onMode('signin')}>
          Back to sign in
        </Button>
      </div>
    )

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <h2 className="text-3xl font-medium">Create your account</h2>
        <p className="mt-1 text-sm text-ink-3">Free. Takes a minute.</p>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      <Field label="Your name">
        <input className="field" autoComplete="name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </Field>
      <Field label="Email">
        <input className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Password" hint="At least 8 characters">
        <input className="field" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Field label="Confirm password">
        <input className="field" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={busy}>
        Create account
      </Button>
      <p className="text-center text-sm text-ink-3">
        Already have one?{' '}
        <button type="button" className="font-medium text-brand-ink hover:underline" onClick={() => onMode('signin')}>
          Sign in
        </button>
      </p>
    </form>
  )
}

function Forgot({ onMode }: { onMode: (m: Mode) => void }) {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
    setBusy(false)
    // The same answer whether or not the address has an account, so the form cannot be used to find out.
    setSent(true)
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <h2 className="text-3xl font-medium">Reset your password</h2>
        <p className="mt-1 text-sm text-ink-3">We will email you a link to set a new one</p>
      </div>
      {sent ? (
        <Notice tone="good">If {email} has an account, a reset link is on its way. Open it on this device.</Notice>
      ) : (
        <>
          <Field label="Email">
            <input className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={busy}>
            Send reset link
          </Button>
        </>
      )}
      <Button variant="ghost" className="w-full" onClick={() => onMode('signin')}>
        Back to sign in
      </Button>
    </form>
  )
}

/** Shown, and not dismissable, after a recovery link or when an admin requires it. */
export function ForcedPasswordChange() {
  const { passwordChanged, signOut, user } = useAuth()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (password !== confirm) return setError('The passwords do not match')
    if (password.length < 8) return setError('Use at least 8 characters')
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password })
    if (error) {
      setBusy(false)
      return setError(error.message)
    }
    await passwordChanged()
    setBusy(false)
    toast('Password updated', 'success')
  }
  return (
    <div className="grid min-h-dvh place-items-center px-5">
      <form onSubmit={submit} className="card card-pad w-full max-w-sm animate-pop space-y-4">
        <Logo className="size-11" />
        <div>
          <h2 className="text-2xl font-medium">Set a new password</h2>
          <p className="mt-1 text-sm text-ink-3">For {user?.email}. You will stay signed in.</p>
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
        <Field label="New password" hint="At least 8 characters">
          <input className="field" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        </Field>
        <Field label="Confirm">
          <input className="field" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          Save password
        </Button>
        <Button variant="ghost" className="w-full" onClick={signOut}>
          Sign out instead
        </Button>
      </form>
    </div>
  )
}

type IncomingLink = { go: string } | { emailToken: string } | 'refused' | null

function readIncomingLink(): IncomingLink {
  const p = new URLSearchParams(window.location.search)
  const link = p.get('link')
  if (window.location.pathname === '/secure-email-link' && link) {
    try {
      const target = new URL(link)
      if (target.protocol === 'https:' && trustedOrigins().has(target.origin)) return { go: target.href }
    } catch {
      /* fall through */
    }
    return 'refused'
  }
  const token = p.get('token')
  return p.get('type') === 'email_change' && token ? { emailToken: token } : null
}

/**
 * Links that arrive in the URL before anything renders:
 *  - /secure-email-link?link=… follows only https links to this site or our own
 *    Supabase project / proxy (anything else would be an open redirect).
 *  - ?type=email_change&token=… confirms an email change, then signs out.
 * Returns true while it is handling one, so the app shows a spinner instead.
 */
export function useIncomingLinks(): boolean {
  // Read once: handling a link rewrites the URL, and a second look would misread it.
  const [link] = useState(readIncomingLink)
  const [busy, setBusy] = useState(link !== null && link !== 'refused')
  useEffect(() => {
    if (!link) return
    if (link === 'refused') {
      window.history.replaceState({}, '', '/')
      return
    }
    if ('go' in link) {
      window.location.replace(link.go)
      return
    }
    ;(async () => {
      const { error } = await supabase.auth.verifyOtp({ token_hash: link.emailToken, type: 'email_change' })
      window.history.replaceState({}, '', '/')
      if (error) toast(`Email verification failed: ${errorMessage(error)}`, 'error')
      else {
        await supabase.auth.signOut()
        toast('Email changed. Sign in with your new address.', 'success')
      }
      setBusy(false)
    })()
  }, [link])
  return busy
}
