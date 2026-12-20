import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { BarChart3, CloudOff, Eye, EyeOff, Home, LifeBuoy, ListOrdered, Moon, Plus, RefreshCw, Search, Settings, Shield, Sun, Wallet } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useAuth } from '@/lib/auth'
import { useExpenses, flushOutbox } from '@/lib/data'
import { openAdd, openSearch } from '@/lib/ui-store'
import { applyUpdate, usePwa } from '@/lib/pwa'
import { resolvedTheme, usePrivacy, useTheme } from '@/lib/theme'
import { IconButton } from './ui'
import { Logo } from './Logo'

const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/activity', label: 'Activity', icon: ListOrdered },
  { to: '/budget', label: 'Budget', icon: Wallet },
  { to: '/insights', label: 'Insights', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
]

const TITLES: Record<string, string> = {
  '/activity': 'Activity',
  '/budget': 'Budget',
  '/insights': 'Insights',
  '/settings': 'Settings',
  '/admin': 'Admin',
  '/help': 'Help',
}

export function Shell() {
  const { isAdmin, displayName, user } = useAuth()
  const [themePref, setTheme] = useTheme()
  const [privacy, setPrivacy] = usePrivacy()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { pendingCount } = useExpenses()
  const pwa = usePwa()
  const online = useOnline()

  // Send anything queued offline: now, on reconnect, and when the app returns to the foreground.
  useEffect(() => {
    if (!user) return
    const go = () => void flushOutbox(qc, user.id, { quiet: false })
    void flushOutbox(qc, user.id, { quiet: true })
    window.addEventListener('online', go)
    const vis = () => document.visibilityState === 'visible' && go()
    document.addEventListener('visibilitychange', vis)
    return () => {
      window.removeEventListener('online', go)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [qc, user])

  // Keyboard: n add · / or Ctrl+K search · ? help · g then h/a/b/i/s to go.
  useEffect(() => {
    let g = false
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        openSearch()
        return
      }
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]') || e.metaKey || e.ctrlKey || e.altKey) return
      if (g) {
        g = false
        const to = { h: '/', a: '/activity', b: '/budget', i: '/insights', s: '/settings' }[e.key]
        if (to) navigate(to)
        return
      }
      if (e.key === 'n') {
        e.preventDefault()
        openAdd()
      } else if (e.key === '/') {
        e.preventDefault()
        openSearch()
      } else if (e.key === '?') {
        navigate('/help')
      } else if (e.key === 'g') {
        g = true
        setTimeout(() => (g = false), 1200)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [pathname])

  const dark = resolvedTheme(themePref) === 'dark'
  const title = TITLES[pathname] ?? ''
  const initial = displayName.charAt(0).toUpperCase()

  const syncChip =
    !online || pendingCount > 0 ? (
      <button
        type="button"
        onClick={() => user && flushOutbox(qc, user.id)}
        className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold', online ? 'bg-warn/15 text-warn' : 'bg-bad/15 text-bad')}
        title={online ? 'Tap to sync now' : 'Offline — new expenses are kept on this device'}
      >
        {online ? <RefreshCw className="size-3.5" /> : <CloudOff className="size-3.5" />}
        {online ? `${pendingCount} to sync` : pendingCount ? `Offline · ${pendingCount} queued` : 'Offline'}
      </button>
    ) : null

  return (
    <div className="min-h-dvh md:flex">
      {/* ---------- desktop sidebar ---------- */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-line bg-bg-2/60 px-4 py-5 md:flex">
        <NavLink to="/" className="mb-6 flex items-center gap-2.5 px-2">
          <Logo className="size-9" />
          <span className="font-display text-lg font-semibold">Expenses</span>
        </NavLink>
        <button
          type="button"
          onClick={() => openAdd()}
          className="mb-5 flex h-11 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-brand to-brand-2 font-semibold text-white shadow-lg shadow-brand/30 transition hover:brightness-110 active:scale-[0.98]"
        >
          <Plus className="size-5" /> Add expense
          <kbd className="ml-1 rounded-md bg-white/20 px-1.5 text-[10px]">N</kbd>
        </button>
        <nav className="flex flex-col gap-1">
          {NAV.map((n) => (
            <SideLink key={n.to} {...n} />
          ))}
          {isAdmin && <SideLink to="/admin" label="Admin" icon={Shield} />}
          <SideLink to="/help" label="Help" icon={LifeBuoy} />
        </nav>
        <button type="button" onClick={openSearch} className="mt-4 flex items-center gap-2 rounded-2xl border border-line bg-surface px-3 py-2 text-sm text-ink-3 hover:text-ink-2">
          <Search className="size-4" /> Search
          <kbd className="ml-auto rounded-md border border-line px-1.5 text-[10px]">Ctrl K</kbd>
        </button>
        <div className="mt-auto flex items-center gap-2 rounded-2xl border border-line bg-surface p-2">
          <NavLink to="/settings" className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand to-brand-2 font-bold text-white">{initial}</span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{displayName}</span>
              <span className="block truncate text-xs text-ink-3">{user?.email}</span>
            </span>
          </NavLink>
          <IconButton label={privacy ? 'Show amounts' : 'Hide amounts'} className="size-8" onClick={() => setPrivacy(!privacy)}>
            {privacy ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </IconButton>
          <IconButton label={dark ? 'Light theme' : 'Dark theme'} className="size-8" onClick={() => setTheme(dark ? 'light' : 'dark')}>
            {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </IconButton>
        </div>
      </aside>

      {/* ---------- main column ---------- */}
      <div className="min-w-0 flex-1">
        <header className="pt-safe sticky top-0 z-30 border-b border-line bg-bg/80 backdrop-blur-xl md:border-none md:bg-transparent md:backdrop-blur-none">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 md:h-16 md:px-8">
            <div className="flex min-w-0 flex-1 items-center gap-2.5 md:hidden">
              {title ? (
                <h1 className="truncate text-lg font-semibold">{title}</h1>
              ) : (
                <>
                  <Logo className="size-8" />
                  <span className="font-display text-base font-semibold">Expenses</span>
                </>
              )}
            </div>
            <div className="hidden flex-1 md:block">{title && <h1 className="text-2xl font-semibold">{title}</h1>}</div>
            {syncChip}
            <IconButton label="Search" className="md:hidden" onClick={openSearch}>
              <Search className="size-5" />
            </IconButton>
            <IconButton label={privacy ? 'Show amounts' : 'Hide amounts'} className="md:hidden" onClick={() => setPrivacy(!privacy)}>
              {privacy ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
            </IconButton>
            <NavLink to="/settings" aria-label="Settings" className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-brand to-brand-2 text-sm font-bold text-white md:hidden">
              {initial}
            </NavLink>
          </div>
        </header>

        {pwa.updateReady && (
          <div className="mx-auto max-w-6xl px-4 pt-3 md:px-8">
            <button type="button" onClick={applyUpdate} className="flex w-full items-center gap-2 rounded-2xl border border-brand/30 bg-brand/10 px-4 py-2.5 text-left text-sm text-brand-ink">
              <RefreshCw className="size-4" /> A new version is ready. <span className="ml-auto font-semibold">Reload</span>
            </button>
          </div>
        )}

        <main className="mx-auto max-w-6xl px-4 pt-4 pb-32 md:px-8 md:pb-12">
          <Outlet />
        </main>
      </div>

      {/* ---------- phone tab bar ---------- */}
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/85 backdrop-blur-xl md:hidden" aria-label="Main">
        <div className="mx-auto grid h-16 max-w-md grid-cols-5 items-center px-2">
          <TabLink to="/" label="Home" icon={Home} end />
          <TabLink to="/activity" label="Activity" icon={ListOrdered} />
          <div className="flex justify-center">
            <button
              type="button"
              aria-label="Add expense"
              onClick={() => openAdd()}
              className="-mt-7 grid size-15 place-items-center rounded-[22px] bg-gradient-to-br from-brand to-brand-2 text-white shadow-xl shadow-brand/40 ring-4 ring-bg transition active:scale-90"
            >
              <Plus className="size-7" strokeWidth={2.5} />
            </button>
          </div>
          <TabLink to="/budget" label="Budget" icon={Wallet} />
          <TabLink to="/insights" label="Insights" icon={BarChart3} />
        </div>
      </nav>
    </div>
  )
}

function SideLink({ to, label, icon: Icon, end }: { to: string; label: string; icon: typeof Home; end?: boolean }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn('flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition', isActive ? 'bg-brand/15 text-brand-ink' : 'text-ink-2 hover:bg-surface hover:text-ink')
      }
    >
      <Icon className="size-[18px]" /> {label}
    </NavLink>
  )
}

function TabLink({ to, label, icon: Icon, end }: { to: string; label: string; icon: typeof Home; end?: boolean }): ReactNode {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => cn('flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium transition', isActive ? 'text-brand-ink' : 'text-ink-3')}>
      {({ isActive }) => (
        <>
          <span className={cn('grid h-7 w-12 place-items-center rounded-full transition', isActive && 'bg-brand/15')}>
            <Icon className="size-5" />
          </span>
          {label}
        </>
      )}
    </NavLink>
  )
}

export function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}
