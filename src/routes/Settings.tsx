import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Download, GitMerge, LifeBuoy, LogOut, Monitor, Moon, Pencil, Plus, Shield, Sun, Trash2 } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { useExpenses, useTypeMutations, useTypes } from '@/lib/data'
import { supabase } from '@/lib/supabase'
import { toast } from '@/lib/toast'
import { confirmDialog } from '@/lib/confirm'
import { useTheme, usePrivacy } from '@/lib/theme'
import { promptInstall, usePwa } from '@/lib/pwa'
import { ICON_CHOICES, PALETTE, categoryColor, categoryIcon } from '@/lib/categories'
import { APP_VERSION } from '@/lib/config'
import { cn } from '@/lib/cn'
import { Button, CategoryIcon, Field, IconButton, Money, Notice, Segmented, Sheet, Switch } from '@/components/ui'
import { SettingRow, SettingsSection } from '@/components/Section'
import { RecurringSettings } from '@/features/recurring/RecurringSettings'
import { CaptureSettings } from '@/features/capture/CaptureSettings'
import { NotificationSettings } from '@/features/notifications/NotificationSettings'
import { LockSettings } from '@/features/lock/LockGate'
import { DataSettings } from '@/features/data/DataSettings'

const JUMPS = [
  ['profile', 'Profile'],
  ['appearance', 'Appearance'],
  ['tracking', 'Tracking'],
  ['categories', 'Categories'],
  ['recurring', 'Recurring'],
  ['capture', 'Auto-capture'],
  ['notifications', 'Notifications'],
  ['app', 'App & security'],
  ['data', 'Import & export'],
] as const

export default function Settings() {
  const { isAdmin, signOut } = useAuth()
  return (
    <div className="space-y-5">
      <nav className="rail -mx-4 px-4 md:mx-0 md:flex-wrap md:px-0" aria-label="Settings sections">
        {JUMPS.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="chip">
            {label}
          </a>
        ))}
      </nav>
      <ProfileSection />
      <AppearanceSection />
      <TrackingSection />
      <CategoriesSection />
      <div id="recurring" className="scroll-mt-20">
        <RecurringSettings />
      </div>
      <div id="capture" className="scroll-mt-20">
        <CaptureSettings />
      </div>
      <div id="notifications" className="scroll-mt-20">
        <NotificationSettings />
      </div>
      <AppSection />
      <div id="data" className="scroll-mt-20">
        <DataSettings />
      </div>
      <section className="card card-pad space-y-1">
        <LinkRow to="/help" icon={<LifeBuoy className="size-5" />} label="Help & shortcuts" />
        {isAdmin && <LinkRow to="/admin" icon={<Shield className="size-5" />} label="Admin" />}
        <button type="button" onClick={signOut} className="flex w-full items-center gap-3 rounded-2xl px-2 py-3 text-left font-medium text-bad hover:bg-bad/10">
          <LogOut className="size-5" /> Sign out
        </button>
      </section>
      <p className="pb-4 text-center text-xs text-ink-3">Expenses {APP_VERSION}</p>
    </div>
  )
}

function LinkRow({ to, icon, label }: { to: string; icon: ReactNode; label: string }) {
  return (
    <Link to={to} className="flex items-center gap-3 rounded-2xl px-2 py-3 font-medium hover:bg-surface-2">
      <span className="text-ink-2">{icon}</span>
      <span className="flex-1">{label}</span>
      <ChevronRight className="size-4 text-ink-3" />
    </Link>
  )
}

/* -------------------------------- profile -------------------------------- */

function ProfileSection() {
  const { user, displayName, signOut } = useAuth()
  const [name, setName] = useState(displayName)
  const [email, setEmail] = useState(user?.email ?? '')
  const [busy, setBusy] = useState(false)
  const [pw, setPw] = useState({ next: '', confirm: '' })
  const [pwBusy, setPwBusy] = useState(false)

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault()
    const cleanName = name.trim()
    const cleanEmail = email.trim()
    setBusy(true)
    try {
      if (cleanName && cleanName !== displayName) {
        const { error } = await supabase.auth.updateUser({ data: { display_name: cleanName, name: cleanName, full_name: cleanName } })
        if (error) throw error
        toast('Name updated', 'success')
      }
      if (cleanEmail && cleanEmail !== user?.email) {
        const ok = await confirmDialog({
          title: 'Change your email?',
          message: `We will send a link to both ${user?.email} and ${cleanEmail}. Open each to finish. You will be signed out now.`,
          confirmLabel: 'Send links',
        })
        if (!ok) return
        const { error } = await supabase.auth.updateUser({ email: cleanEmail }, { emailRedirectTo: `${window.location.origin}?type=email_change` })
        if (error) throw error
        toast('Check both inboxes for the confirmation links', 'info', { duration: 7000 })
        setTimeout(signOut, 2500)
      }
    } catch (err) {
      toast((err as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const savePassword = async (e: FormEvent) => {
    e.preventDefault()
    if (pw.next !== pw.confirm) return toast('The passwords do not match', 'error')
    if (pw.next.length < 8) return toast('Use at least 8 characters', 'error')
    setPwBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw.next })
    setPwBusy(false)
    if (error) return toast(error.message, 'error')
    setPw({ next: '', confirm: '' })
    toast('Password changed', 'success')
  }

  return (
    <SettingsSection id="profile" title="Profile">
      <form onSubmit={saveProfile} className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">
          <input className="field" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </Field>
        <Field label="Email">
          <input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </Field>
        <div className="sm:col-span-2">
          <Button type="submit" variant="secondary" loading={busy} disabled={name.trim() === displayName && email.trim() === user?.email}>
            Save profile
          </Button>
        </div>
      </form>
      <form onSubmit={savePassword} className="mt-5 grid gap-3 border-t border-line pt-5 sm:grid-cols-2">
        <Field label="New password">
          <input className="field" type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
        </Field>
        <Field label="Confirm">
          <input className="field" type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <Button type="submit" variant="secondary" loading={pwBusy} disabled={!pw.next}>
            Change password
          </Button>
        </div>
      </form>
    </SettingsSection>
  )
}

/* ------------------------------ appearance ------------------------------- */

function AppearanceSection() {
  const [theme, setTheme] = useTheme()
  const [privacy, setPrivacy] = usePrivacy()
  return (
    <SettingsSection id="appearance" title="Appearance" description="These apply to this device only.">
      <SettingRow title="Theme">
        <Segmented
          value={theme}
          onChange={setTheme}
          size="sm"
          options={[
            { value: 'system', label: <Monitor className="size-4" aria-label="System" /> },
            { value: 'light', label: <Sun className="size-4" aria-label="Light" /> },
            { value: 'dark', label: <Moon className="size-4" aria-label="Dark" /> },
          ]}
        />
      </SettingRow>
      <SettingRow title="Hide amounts" description="Blur every figure until you hover or tap it — for showing the app to someone.">
        <Switch checked={privacy} onChange={setPrivacy} label="Hide amounts" />
      </SettingRow>
    </SettingsSection>
  )
}

/* ------------------------------- tracking -------------------------------- */

function TrackingSection() {
  const { settings, saveSettings, settingsSynced } = useAuth()
  return (
    <SettingsSection
      id="tracking"
      title="Tracking"
      description={settingsSynced ? 'Saved to your account, so they follow you to every device.' : 'Saved on this device. Run the cross-device settings migration to sync them.'}
    >
      <SettingRow title="Track billed and unbilled separately" description="For spending someone else pays back (work, a client). Off: one simple total and one budget.">
        <Switch checked={settings.trackBilling} onChange={(v) => saveSettings({ trackBilling: v })} label="Track billed and unbilled" />
      </SettingRow>
      {settings.trackBilling && (
        <SettingRow title="New expenses start as billed">
          <Switch checked={settings.defaultBilled} onChange={(v) => saveSettings({ defaultBilled: v })} label="Default to billed" />
        </SettingRow>
      )}
    </SettingsSection>
  )
}

/* ------------------------------ categories ------------------------------- */

function CategoriesSection() {
  const { types } = useTypes()
  const { expenses } = useExpenses()
  const m = useTypeMutations()
  const [adding, setAdding] = useState('')
  const [editing, setEditing] = useState<string | null>(null)

  const usage = new Map<string, { count: number; total: number }>()
  for (const e of expenses) {
    const u = usage.get(e.type) ?? { count: 0, total: 0 }
    u.count++
    u.total += e.amount
    usage.set(e.type, u)
  }

  return (
    <SettingsSection id="categories" title="Categories" description="Give each one an icon and colour. Renaming updates every past expense.">
      <form
        className="mb-4 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault()
          if (await m.add(adding)) setAdding('')
        }}
      >
        <input className="field" placeholder="New category, e.g. Groceries" value={adding} maxLength={40} onChange={(e) => setAdding(e.target.value)} />
        <Button type="submit" icon={<Plus className="size-4" />} disabled={!adding.trim()}>
          Add
        </Button>
      </form>
      <div className="grid gap-2 sm:grid-cols-2">
        {types.map((t) => {
          const u = usage.get(t.name)
          return (
            <button key={t.id} type="button" onClick={() => setEditing(t.name)} className="flex items-center gap-3 rounded-2xl border border-line bg-surface-2/50 p-2.5 text-left transition hover:border-line-strong">
              <CategoryIcon name={t.name} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{t.name}</span>
                <span className="block text-xs text-ink-3">
                  {u ? (
                    <>
                      {u.count} · <Money value={u.total} />
                    </>
                  ) : (
                    'Not used yet'
                  )}
                </span>
              </span>
              <Pencil className="size-4 text-ink-3" />
            </button>
          )
        })}
      </div>
      <CategoryEditor name={editing} onClose={() => setEditing(null)} inUse={editing ? (usage.get(editing)?.count ?? 0) : 0} />
    </SettingsSection>
  )
}

function CategoryEditor({ name, onClose, inUse }: { name: string | null; onClose: () => void; inUse: number }) {
  const { settings, saveSettings } = useAuth()
  const { names } = useTypes()
  const m = useTypeMutations()
  const [rename, setRename] = useState('')
  const [mergeInto, setMergeInto] = useState('')
  const [lastName, setLastName] = useState<string | null>(null)
  if (name !== lastName) {
    setLastName(name)
    setRename(name ?? '')
    setMergeInto('')
  }
  if (!name) return <Sheet open={false} onClose={onClose}>{null}</Sheet>

  const icon = categoryIcon(name, settings.typeIcons)
  const color = categoryColor(name, settings.typeColors)
  const setIcon = (v: string) => saveSettings({ typeIcons: { ...settings.typeIcons, [name]: v } })
  const setColor = (v: string) => saveSettings({ typeColors: { ...settings.typeColors, [name]: v } })
  const moveKeys = (from: string, to: string) => {
    const icons = { ...settings.typeIcons }
    const colors = { ...settings.typeColors }
    const limits = { ...settings.categoryBudgets }
    for (const map of [icons, colors, limits] as Record<string, unknown>[]) {
      if (from in map) {
        if (!(to in map)) map[to] = map[from]
        delete map[from]
      }
    }
    return saveSettings({ typeIcons: icons as Record<string, string>, typeColors: colors as Record<string, string>, categoryBudgets: limits as Record<string, number> })
  }

  return (
    <Sheet open onClose={onClose} title={name} subtitle={inUse ? `${inUse} expense${inUse === 1 ? '' : 's'}` : 'Not used yet'}>
      <p className="label">Icon</p>
      <div className="grid grid-cols-8 gap-1.5 sm:grid-cols-10">
        {ICON_CHOICES.map((c) => (
          <button key={c} type="button" onClick={() => setIcon(c)} className={cn('grid aspect-square place-items-center rounded-xl text-xl transition hover:bg-surface-3', c === icon && 'bg-brand/20 ring-2 ring-brand')}>
            {c}
          </button>
        ))}
      </div>
      <p className="label mt-5">Colour</p>
      <div className="flex flex-wrap gap-2">
        {PALETTE.map((c) => (
          <button key={c} type="button" aria-label={`Colour ${c}`} onClick={() => setColor(c)} className={cn('size-9 rounded-full transition hover:scale-110', c === color && 'ring-2 ring-ink ring-offset-2 ring-offset-surface')} style={{ background: c }} />
        ))}
      </div>

      <form
        className="mt-6 flex items-end gap-2 border-t border-line pt-5"
        onSubmit={async (e) => {
          e.preventDefault()
          const to = rename.trim()
          if (await m.rename(name, to)) {
            await moveKeys(name, to)
            onClose()
          }
        }}
      >
        <Field label="Rename" className="flex-1">
          <input className="field" value={rename} maxLength={40} onChange={(e) => setRename(e.target.value)} />
        </Field>
        <Button type="submit" variant="secondary" icon={<Pencil className="size-4" />} disabled={!rename.trim() || rename.trim() === name}>
          Rename
        </Button>
      </form>

      <div className="mt-5 flex items-end gap-2">
        <Field label="Merge into" hint="Moves every expense across, then removes this one." className="flex-1">
          <select className="field" value={mergeInto} onChange={(e) => setMergeInto(e.target.value)}>
            <option value="">Choose a category…</option>
            {names.filter((n) => n !== name).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </Field>
        <Button
          variant="secondary"
          icon={<GitMerge className="size-4" />}
          disabled={!mergeInto}
          onClick={async () => {
            const ok = await confirmDialog({ title: `Merge into ${mergeInto}?`, message: `${inUse} expense${inUse === 1 ? '' : 's'} will move from ${name} to ${mergeInto}. This cannot be undone.`, confirmLabel: 'Merge' })
            if (ok && (await m.merge(name, mergeInto))) {
              await moveKeys(name, mergeInto)
              onClose()
            }
          }}
        >
          Merge
        </Button>
      </div>

      <div className="mt-6 border-t border-line pt-5">
        {inUse ? (
          <Notice>To delete {name}, merge it into another category first.</Notice>
        ) : (
          <Button
            variant="danger"
            icon={<Trash2 className="size-4" />}
            onClick={async () => {
              if ((await confirmDialog({ title: `Delete ${name}?`, confirmLabel: 'Delete', danger: true })) && (await m.remove(name))) onClose()
            }}
          >
            Delete category
          </Button>
        )}
      </div>
    </Sheet>
  )
}

/* ---------------------------------- app ---------------------------------- */

function AppSection() {
  const pwa = usePwa()
  return (
    <SettingsSection id="app" title="App & security">
      <SettingRow
        title="Install on this device"
        description={
          pwa.installed
            ? 'Installed — you are using the app.'
            : pwa.canInstall
              ? 'Opens full-screen from your home screen or dock, works offline, and can send notifications.'
              : pwa.isIOS
                ? 'In Safari: Share → Add to Home Screen, then open it from that icon. Notifications on iPhone need this.'
                : 'Use your browser menu → Install app (Chrome, Edge) or Add to Dock (Safari on Mac).'
        }
      >
        {pwa.canInstall && !pwa.installed && (
          <Button size="sm" icon={<Download className="size-4" />} onClick={() => promptInstall()}>
            Install
          </Button>
        )}
      </SettingRow>
      <LockSettings />
      <SettingRow title="Keyboard shortcuts" description="N add · / or Ctrl K search · G then H/A/B/I/S to jump · ? help" className="hidden md:flex">
        <IconButton label="Help" onClick={() => (window.location.href = '/help')}>
          <ChevronRight className="size-4" />
        </IconButton>
      </SettingRow>
    </SettingsSection>
  )
}
