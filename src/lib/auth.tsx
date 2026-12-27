import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from './supabase'
import { normalizeSettings, readLocalSettings, writeLocalSettings } from './settings'
import type { Settings } from './types'

interface AuthState {
  ready: boolean
  session: Session | null
  user: User | null
  /** Arrived through a password-recovery link: a new password must be set first. */
  recovery: boolean
  /** user_profiles.requires_password_reset — the same gate, set by an admin or a recovery. */
  mustChangePassword: boolean
  isAdmin: boolean
  settings: Settings
  /** Whether user_profiles.settings exists, so settings follow the person between devices. */
  settingsSynced: boolean
  saveSettings: (patch: Partial<Settings>) => Promise<void>
  passwordChanged: () => Promise<void>
  signOut: () => Promise<void>
  displayName: string
}

const Ctx = createContext<AuthState | null>(null)

/* Things to do while still signed in, before the session goes (forget this
   device's push subscription, so the next person here does not get your
   payment notifications). Registered by features, to keep this file free of them. */
const beforeSignOut = new Set<() => Promise<void> | void>()
export function onBeforeSignOut(fn: () => Promise<void> | void) {
  beforeSignOut.add(fn)
  return () => beforeSignOut.delete(fn)
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [ready, setReady] = useState(false)
  const [session, setSession] = useState<Session | null>(null)
  const [recovery, setRecovery] = useState(false)
  const [mustChangePassword, setMustChange] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const [settings, setSettings] = useState<Settings>(normalizeSettings({}))
  const [settingsSynced, setSynced] = useState(false)
  const settingsRef = useRef(settings)
  useLayoutEffect(() => {
    settingsRef.current = settings
  }, [settings])

  const user = session?.user ?? null
  const userId = user?.id

  // Another person (or a new sign-in): start from what this device remembers of them.
  const [settingsFor, setSettingsFor] = useState<string>()
  if (userId !== settingsFor) {
    setSettingsFor(userId)
    if (userId) setSettings(normalizeSettings(readLocalSettings(userId)))
  }

  useEffect(() => {
    let alive = true
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return
      setSession(data.session)
      setReady(true)
    }).catch(() => alive && setReady(true))
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      if (event === 'SIGNED_OUT') {
        setRecovery(false)
        setMustChange(false)
        setIsAdmin(false)
        qc.clear()
      }
      setSession(next)
      setReady(true)
    })
    return () => {
      alive = false
      sub.subscription.unsubscribe()
    }
  }, [qc])

  // The profile row: forced password change, admin flag, synced settings.
  useEffect(() => {
    if (!userId) return
    let alive = true
    ;(async () => {
      const base = await supabase.from('user_profiles').select('requires_password_reset').eq('user_id', userId).maybeSingle()
      if (alive && base.data?.requires_password_reset) setMustChange(true)
      // Optional columns, each added by a migration a deployment may not have run.
      const admin = await supabase.from('user_profiles').select('is_admin').eq('user_id', userId).maybeSingle()
      if (alive) setIsAdmin(!admin.error && !!admin.data?.is_admin)
      const synced = await supabase.from('user_profiles').select('settings').eq('user_id', userId).maybeSingle()
      if (!alive) return
      if (!synced.error) {
        setSynced(true)
        if (synced.data?.settings && typeof synced.data.settings === 'object') {
          const merged = normalizeSettings({ ...readLocalSettings(userId), ...synced.data.settings })
          setSettings(merged)
          writeLocalSettings(userId, merged)
        }
      }
    })().catch(() => undefined)
    return () => {
      alive = false
    }
  }, [userId])

  const saveSettings = useCallback(
    async (patch: Partial<Settings>) => {
      if (!userId) return
      const next = normalizeSettings({ ...settingsRef.current, ...patch })
      setSettings(next)
      writeLocalSettings(userId, next)
      const { error } = await supabase.from('user_profiles').upsert([{ user_id: userId, settings: next }], { onConflict: 'user_id' })
      setSynced(!error)
    },
    [userId],
  )

  const passwordChanged = useCallback(async () => {
    if (userId) await supabase.from('user_profiles').upsert([{ user_id: userId, requires_password_reset: false }], { onConflict: 'user_id' })
    setRecovery(false)
    setMustChange(false)
  }, [userId])

  const signOut = useCallback(async () => {
    for (const fn of beforeSignOut) {
      try {
        await fn()
      } catch {
        /* best effort */
      }
    }
    await supabase.auth.signOut().catch(() => undefined)
    qc.clear()
  }, [qc])

  const meta = (user?.user_metadata ?? {}) as Record<string, string | undefined>
  const displayName = meta.display_name || meta.name || meta.full_name || user?.email?.split('@')[0] || 'there'

  const value = useMemo<AuthState>(
    () => ({ ready, session, user, recovery, mustChangePassword, isAdmin, settings, settingsSynced, saveSettings, passwordChanged, signOut, displayName }),
    [ready, session, user, recovery, mustChangePassword, isAdmin, settings, settingsSynced, saveSettings, passwordChanged, signOut, displayName],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth outside AuthProvider')
  return v
}

/** For components that only render signed in. */
export function useUser(): User {
  const { user } = useAuth()
  if (!user) throw new Error('useUser while signed out')
  return user
}
