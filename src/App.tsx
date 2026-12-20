import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { useAuth } from './lib/auth'
import { openAdd } from './lib/ui-store'
import { Shell } from './components/Shell'
import { ConfirmHost, Spinner, Toaster } from './components/ui'
import { Logo } from './components/Logo'
import { AuthScreen, ForcedPasswordChange, useIncomingLinks } from './routes/Auth'
import Home from './routes/Home'
import { AddExpenseHost } from './features/entry/AddExpenseSheet'
import { EditExpenseHost } from './features/entry/EditExpenseSheet'
import { SearchHost } from './features/activity/SearchPalette'
import { BudgetAlertsWatcher } from './features/insights/BudgetAlerts'
import { LockGate } from './features/lock/LockGate'

const Activity = lazy(() => import('./routes/Activity'))
const Insights = lazy(() => import('./routes/Insights'))
const Budget = lazy(() => import('./routes/Budget'))
const Settings = lazy(() => import('./routes/Settings'))
const Admin = lazy(() => import('./routes/Admin'))
const Help = lazy(() => import('./routes/Help'))

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <Logo className="size-16 animate-pulse" />
    </div>
  )
}

export function App() {
  const { ready, user, recovery, mustChangePassword, isAdmin } = useAuth()
  const handlingLink = useIncomingLinks()

  if (!ready || handlingLink) return <Splash />
  return (
    <>
      {!user ? (
        <AuthScreen />
      ) : recovery || mustChangePassword ? (
        <ForcedPasswordChange />
      ) : (
        <LockGate>
          <LaunchActions />
          <Routes>
            <Route element={<Shell />}>
              <Route index element={<Home />} />
              <Route path="activity" element={<Lazy><Activity /></Lazy>} />
              <Route path="insights" element={<Lazy><Insights /></Lazy>} />
              <Route path="budget" element={<Lazy><Budget /></Lazy>} />
              <Route path="settings" element={<Lazy><Settings /></Lazy>} />
              <Route path="help" element={<Lazy><Help /></Lazy>} />
              <Route path="admin" element={<Lazy>{isAdmin ? <Admin /> : <NotAdmin />}</Lazy>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
          <AddExpenseHost />
          <EditExpenseHost />
          <SearchHost />
          <BudgetAlertsWatcher />
        </LockGate>
      )}
      <Toaster />
      <ConfirmHost />
    </>
  )
}

function Lazy({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="grid h-60 place-items-center"><Spinner /></div>}>
      {children}
    </Suspense>
  )
}

/**
 * Home-screen shortcuts and links that open the app on an action:
 * ?add=1, ?scan=1, ?amount=450 (1.x SMS shortcut). ?capture= and ?share_text=
 * are read by the capture feature. Handled once, then removed from the URL.
 */
function LaunchActions() {
  const navigate = useNavigate()
  useEffect(() => {
    const p = new URLSearchParams(window.location.search)
    const amount = Number(p.get('amount'))
    if (p.get('add') === '1') openAdd()
    else if (p.get('scan') === '1') openAdd({ scan: true })
    else if (amount > 0 && Number.isFinite(amount)) openAdd({ amount: Math.round(amount * 100) / 100, source: 'From your SMS shortcut' })
    const handled = ['add', 'scan', 'amount', 'source']
    if (handled.some((k) => p.has(k))) {
      handled.forEach((k) => p.delete(k))
      const rest = p.toString()
      navigate({ pathname: window.location.pathname, search: rest ? `?${rest}` : '' }, { replace: true })
    }
  }, [navigate])
  return null
}

/** /admin for an account without the flag (or before the profile check has answered). */
function NotAdmin() {
  return (
    <div className="card card-pad mx-auto mt-10 max-w-md text-center">
      <h2 className="text-lg font-semibold">Admin only</h2>
      <p className="mt-1 text-sm text-ink-3">This page is for accounts with the admin flag. If you have it, it appears here in a moment.</p>
    </div>
  )
}
