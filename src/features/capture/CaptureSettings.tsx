import { useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, CheckCircle2, ChevronDown, Clock, Copy, KeyRound, Mail, Smartphone, TestTube2, X } from 'lucide-react'
import { useAuth, useUser } from '@/lib/auth'
import { toast } from '@/lib/toast'
import { confirmDialog } from '@/lib/confirm'
import { cn } from '@/lib/cn'
import { Button, Field, Notice, Spinner } from '@/components/ui'
import { SettingsSection } from '@/components/Section'
import {
  ago, CAPTURE_URL, captureKeys, ensureCaptureKey, fetchCaptureStatus, lastHeard, resultText, rotateCaptureKey, sampleMessage,
  sendToCapture, SOURCES, useCaptureSeen, type CaptureStatus, type SendResult,
} from './api'

const NEVER_HINT: Record<string, string> = {
  sms: 'Not yet. Set up the iPhone Shortcut or MacroDroid below — the next bank SMS shows here.',
  email: 'Not yet. In the Gmail script, run testConnection once — it shows here without adding anything.',
}

export function CaptureSettings() {
  const user = useUser()
  const qc = useQueryClient()
  const [key, setKey] = useState<string | null | undefined>(undefined)
  const [status, setStatus] = useState<CaptureStatus | null>(null)
  const { seen, refetch } = useCaptureSeen(key !== null && key !== undefined)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<'paste' | 'test' | null>(null)
  const [result, setResult] = useState<SendResult | null>(null)
  const [connectOpen, setConnectOpen] = useState<boolean | null>(null)

  useEffect(() => {
    let alive = true
    Promise.all([ensureCaptureKey(user.id), fetchCaptureStatus()]).then(([k, s]) => {
      if (!alive) return
      setKey(k)
      setStatus(s)
    })
    return () => {
      alive = false
    }
  }, [user.id])

  const address = window.location.origin + CAPTURE_URL
  const last = lastHeard(seen)
  const showConnect = connectOpen ?? !last

  const copy = (value: string) =>
    navigator.clipboard?.writeText(value).then(
      () => toast('Copied', 'success'),
      () => toast('Copy failed — select it and copy by hand', 'error'),
    )

  const send = async (which: 'paste' | 'test') => {
    const body = which === 'paste' ? text.trim() : sampleMessage()
    if (!body) return
    setBusy(which)
    const r = await sendToCapture(user.id, body, which)
    setBusy(null)
    setResult(r)
    if (r.captured) {
      if (which === 'paste') setText('')
      await qc.invalidateQueries({ queryKey: captureKeys.pending(user.id) })
    }
    void refetch()
  }

  const rotate = async () => {
    const ok = await confirmDialog({
      title: 'Make a new key?',
      message: 'The old one stops working at once, so every phone automation and script using it needs the new one',
      confirmLabel: 'Make a new key',
      danger: true,
    })
    if (!ok) return
    const k = await rotateCaptureKey(user.id)
    if (k) {
      setKey(k)
      toast('New key made. Update your shortcut or script with it.', 'success')
    }
  }

  return (
    <SettingsSection
      title="Auto-capture"
      description="Forward your bank's payment SMS or alert emails here. The amount, shop and date are read with plain pattern matching — no AI, nothing paid — and each one waits on Home until you say what it was for. Nothing is filed by itself."
    >
      {key === undefined ? (
        <div className="flex items-center gap-2 text-sm text-ink-3">
          <Spinner className="size-4" /> Checking…
        </div>
      ) : key === null ? (
        <Notice tone="warn">
          One-time setup: run <code>supabase/capture.sql</code> (<code>./scripts/db apply capture</code>, or paste it into the Supabase SQL editor), then reopen this page.
        </Notice>
      ) : (
        <div className="space-y-4">
          {status && !status.deployed && <Notice tone="warn">The capture function is not reachable from here. It runs on Netlify — deploy the site there (the local dev server only runs it with the service key in .env).</Notice>}
          {status?.deployed && !status.ready && <Notice tone="bad">Netlify is missing the Supabase service key (see .env.example), so messages cannot be stored yet</Notice>}

          <div className={cn('rounded-2xl border p-4', last ? 'border-good/30 bg-good/8' : 'border-line bg-surface-2/60')} aria-live="polite">
            <p className="flex items-center gap-2 text-sm font-medium">
              {last ? <CheckCircle2 className="size-4 text-good" /> : <Clock className="size-4 text-ink-3" />}
              {last ? `Working — last message ${ago(last.at)} from ${SOURCES[last.source] ?? last.source}` : 'Waiting for the first message from your phone or Gmail'}
            </p>
            <ul className="mt-3 space-y-2 text-sm">
              {Object.keys(SOURCES)
                .filter((s) => seen[s] || s === 'sms' || s === 'email')
                .map((s) => (
                  <li key={s} className="flex gap-2">
                    <span className={cn('grid h-5 w-4 shrink-0 place-items-center', seen[s] ? 'text-good' : 'text-ink-3')}>{seen[s] ? <Check aria-label="Working" className="size-4" /> : '–'}</span>
                    <span className="w-32 shrink-0 font-medium">{SOURCES[s]}</span>
                    <span className="min-w-0 text-ink-3">{seen[s] ? `${ago(seen[s].at)}${seen[s].result ? ` · ${resultText(seen[s].result)}` : ''}` : (NEVER_HINT[s] ?? 'Never')}</span>
                  </li>
                ))}
            </ul>
          </div>

          <div className="rounded-2xl border border-line">
            <button type="button" onClick={() => setConnectOpen(!showConnect)} className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-medium" aria-expanded={showConnect}>
              <KeyRound className="size-4 text-ink-3" /> Connect a phone or Gmail — your address and key
              <ChevronDown className={cn('ml-auto size-4 text-ink-3 transition', !showConnect && '-rotate-90')} />
            </button>
            {showConnect && (
              <div className="space-y-4 border-t border-line p-4">
                <CopyField label="Send messages to" value={address} onCopy={copy} />
                <CopyField label="Your key" value={key} onCopy={copy} secret />
                <p className="text-xs text-ink-3">
                  Send it as <code>Authorization: Bearer &lt;key&gt;</code>, or add <code>?key=&lt;key&gt;</code> to the address for tools that cannot set a header. It can only add to your list, never read
                  it — but keep it to yourself.{' '}
                  <button type="button" onClick={rotate} className="font-medium text-brand-ink hover:underline">
                    Make a new key
                  </button>
                </p>
                <div className="space-y-2">
                  <Guide icon={<Smartphone className="size-4" />} title="iPhone — a Shortcuts automation">
                    <li>Shortcuts → <strong>Automation</strong> → <strong>+</strong> → <strong>Message</strong>.</li>
                    <li><em>Message Contains</em>: <code>debited</code>. Make one more each for <code>spent</code> and <code>sent</code> if your bank words it that way.</li>
                    <li>Choose <strong>Run Immediately</strong>.</li>
                    <li>
                      Add <strong>Get Contents of URL</strong>: the address above, Method <strong>POST</strong>, header <code>Authorization</code> = <code>Bearer</code> + your key, Request Body <strong>JSON</strong> with{' '}
                      <code>text</code> = <em>Shortcut Input</em> and <code>source</code> = <code>sms</code>.
                    </li>
                  </Guide>
                  <Guide icon={<Smartphone className="size-4" />} title="Android — MacroDroid (free)">
                    <li>New macro. Trigger: <strong>SMS Received</strong>, content contains <code>debited</code> (or your bank's sender).</li>
                    <li>Action: <strong>HTTP Request</strong>, POST to the address above, header <code>Authorization: Bearer</code> + your key, body type <code>text/plain</code>, body <code>[sms_message]</code>.</li>
                    <li>Or share any bank message to the installed app — it lands here the same way.</li>
                  </Guide>
                  <Guide icon={<Mail className="size-4" />} title="Bank alerts, Uber and Rapido receipts — Gmail (free)">
                    <li>Open <strong>script.google.com</strong> → New project, and paste in <code>scripts/gmail-capture.gs</code> from this project.</li>
                    <li>Put the address and key above into <code>CAPTURE_URL</code> and <code>CAPTURE_KEY</code>.</li>
                    <li>Run <code>installTrigger</code> once and allow access. It checks every ten minutes from then on.</li>
                    <li>Run <code>testConnection</code>: Gmail then shows as ✓ above, and nothing is added to your list.</li>
                    <li>Another Gmail account? Do the same there, with the same address and key.</li>
                  </Guide>
                </div>
              </div>
            )}
          </div>

          <Field label="Try it with a real message" hint="Pasted messages go through the same reader your phone uses">
            <textarea className="field min-h-24 resize-y" maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste a bank SMS or alert email here" />
          </Field>
          {result && <Notice tone={result.ok ? (result.captured ? 'good' : 'info') : 'bad'}>{result.message}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" loading={busy === 'paste'} disabled={!text.trim()} onClick={() => send('paste')}>
              Capture it
            </Button>
            <Button size="sm" variant="secondary" icon={<TestTube2 className="size-4" />} loading={busy === 'test'} onClick={() => send('test')}>
              Send a ₹1 sample
            </Button>
          </div>
          <p className="text-xs text-ink-3">Phone notifications for captured payments are in Settings → Notifications</p>
          <ShopNames />
        </div>
      )}
    </SettingsSection>
  )
}

/** The names you gave shops from Home, so a wrong one can be taken back. */
function ShopNames() {
  const { settings, saveSettings } = useAuth()
  const names = Object.entries(settings.shopNames)
  if (!names.length) return null
  return (
    <div>
      <p className="label">Shop names you set</p>
      <ul className="divide-y divide-line rounded-2xl border border-line">
        {names.map(([bank, yours]) => (
          <li key={bank} className="flex items-center gap-2 py-2 pr-2 pl-4 text-sm">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{yours}</span>
              <span className="block truncate text-xs text-ink-3">{bank}</span>
            </span>
            <button
              type="button"
              aria-label={`Forget the name ${yours}`}
              className="grid size-9 shrink-0 place-items-center rounded-xl text-ink-3 hover:bg-bad/15 hover:text-bad"
              onClick={() => saveSettings({ shopNames: Object.fromEntries(names.filter(([k]) => k !== bank)) })}
            >
              <X className="size-4" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function CopyField({ label, value, onCopy, secret }: { label: string; value: string; onCopy: (v: string) => void; secret?: boolean }) {
  const [shown, setShown] = useState(!secret)
  return (
    <div>
      <span className="label">{label}</span>
      <div className="flex gap-2">
        <input
          className="field font-mono text-base md:text-sm"
          readOnly
          value={shown ? value : '•'.repeat(Math.min(32, value.length))}
          onFocus={(e) => {
            if (!shown) setShown(true)
            requestAnimationFrame(() => e.target.select())
          }}
          aria-label={label}
        />
        <Button variant="secondary" size="sm" className="h-auto shrink-0" icon={<Copy className="size-4" />} onClick={() => onCopy(value)}>
          Copy
        </Button>
      </div>
    </div>
  )
}

function Guide({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <details className="group rounded-2xl bg-surface-2/60 px-4 py-3">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium">
        <span className="text-ink-3">{icon}</span> {title}
        <ChevronDown className="ml-auto size-4 text-ink-3 transition group-open:rotate-180" />
      </summary>
      <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-ink-2 [&_code]:rounded [&_code]:bg-surface-3 [&_code]:px-1 [&_code]:text-xs">{children}</ol>
    </details>
  )
}
