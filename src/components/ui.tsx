import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Info, Loader2, X, XCircle } from 'lucide-react'
import { cn } from '@/lib/cn'
import { dismissToast, useToasts } from '@/lib/toast'
import { settleConfirm, useConfirmRequest } from '@/lib/confirm'
import { categoryColor, categoryIcon, tint } from '@/lib/categories'
import { useAuth } from '@/lib/auth'
import { moneyShort, money } from '@/lib/money'
import { monthLabel, type YearMonth } from '@/lib/dates'

/* ------------------------------- buttons --------------------------------- */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand text-white shadow-lg shadow-brand/25 hover:brightness-110',
  secondary: 'border border-line-strong bg-surface-2 text-ink hover:bg-surface-3',
  ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
  danger: 'bg-bad/15 text-bad hover:bg-bad/25',
  soft: 'bg-brand/15 text-brand-ink hover:bg-brand/25',
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading,
  icon,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean; icon?: ReactNode }) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-2xl font-semibold transition active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100',
        size === 'sm' && 'h-9 px-3 text-sm',
        size === 'md' && 'h-11 px-4 text-sm',
        size === 'lg' && 'h-13 px-5 text-base',
        VARIANTS[variant],
        className,
      )}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  )
}

export function IconButton({ label, className, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={cn('inline-flex size-10 items-center justify-center rounded-2xl text-ink-2 transition hover:bg-surface-2 hover:text-ink active:scale-95 disabled:opacity-40', className)}
    >
      {children}
    </button>
  )
}

/* ------------------------------- inputs ---------------------------------- */

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn('relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-40', checked ? 'bg-brand' : 'bg-surface-3')}
    >
      <span className={cn('absolute top-1 left-1 size-5 rounded-full bg-white shadow transition-transform duration-300 ease-[var(--ease-spring)]', checked && 'translate-x-5')} />
    </button>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'md',
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: ReactNode }[]
  className?: string
  size?: 'sm' | 'md'
}) {
  return (
    <div role="radiogroup" className={cn('inline-flex rounded-2xl border border-line bg-surface-2 p-1', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'flex-1 rounded-xl font-semibold whitespace-nowrap transition',
            size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm',
            value === o.value ? 'bg-surface text-ink shadow-sm light:shadow-black/10' : 'text-ink-3 hover:text-ink-2',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Field({ label, hint, error, children, className }: { label?: string; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={cn('block', className)}>
      {label && <span className="label">{label}</span>}
      {children}
      {error ? <span className="mt-1.5 block text-xs text-bad">{error}</span> : hint ? <span className="mt-1.5 block text-xs text-ink-3">{hint}</span> : null}
    </label>
  )
}

/* ------------------------------ feedback --------------------------------- */

export function Progress({ value, tone, className, height = 'h-2' }: { value: number; tone?: string; className?: string; height?: string }) {
  const v = Math.max(0, Math.min(1, value))
  const color = tone ?? (value >= 1 ? 'bg-bad' : value >= 0.85 ? 'bg-warn' : 'bg-good')
  return (
    <div className={cn('overflow-hidden rounded-full bg-surface-3', height, className)} role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn('h-full rounded-full transition-[width] duration-700 ease-[var(--ease-out-expo)]', color)} style={{ width: `${v * 100}%` }} />
    </div>
  )
}

/** A circular gauge. */
export function Ring({ value, size = 120, stroke = 12, children, color, track = 'rgb(255 255 255 / 0.14)' }: { value: number; size?: number; stroke?: number; children?: ReactNode; color?: string; track?: string }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const v = Math.max(0, Math.min(1, value))
  const tone = color ?? (value >= 1 ? '#fb7185' : value >= 0.85 ? '#fbbf24' : '#34d399')
  return (
    <div className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
          style={{ transition: 'stroke-dashoffset 1s var(--ease-out-expo)' }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('size-5 animate-spin text-ink-3', className)} />
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      {icon && <div className="mb-3 grid size-14 place-items-center rounded-3xl bg-surface-2 text-2xl text-ink-3">{icon}</div>}
      <h3 className="text-base font-semibold">{title}</h3>
      {children && <p className="mt-1 max-w-sm text-sm text-ink-3">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function Notice({ tone = 'info', children, className }: { tone?: 'info' | 'warn' | 'bad' | 'good'; children: ReactNode; className?: string }) {
  const tones = { info: 'border-info/30 bg-info/10 text-info', warn: 'border-warn/30 bg-warn/10 text-warn', bad: 'border-bad/30 bg-bad/10 text-bad', good: 'border-good/30 bg-good/10 text-good' }
  const Icon = { info: Info, warn: AlertTriangle, bad: XCircle, good: CheckCircle2 }[tone]
  return (
    <div className={cn('flex gap-2.5 rounded-2xl border px-3.5 py-3 text-sm', tones[tone], className)}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 text-ink-2 [&_strong]:text-ink">{children}</div>
    </div>
  )
}

/* ------------------------------ categories ------------------------------- */

export function CategoryIcon({ name, size = 'md', className }: { name: string; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const { settings } = useAuth()
  const color = categoryColor(name, settings.typeColors)
  return (
    <span
      aria-hidden
      className={cn(
        'inline-grid shrink-0 place-items-center',
        size === 'sm' && 'size-7 rounded-xl text-sm',
        size === 'md' && 'size-10 rounded-2xl text-lg',
        size === 'lg' && 'size-12 rounded-2xl text-xl',
        className,
      )}
      style={{ background: tint(color, 0.16), boxShadow: `inset 0 0 0 1px ${tint(color, 0.25)}` }}
    >
      {categoryIcon(name, settings.typeIcons)}
    </span>
  )
}

export function TypeBadge({ name, className }: { name: string; className?: string }) {
  const { settings } = useAuth()
  const color = categoryColor(name, settings.typeColors)
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold', className)} style={{ background: tint(color, 0.15), color }}>
      {name}
    </span>
  )
}

/** An amount that privacy mode can blur. */
export function Money({ value, short = true, className }: { value: number; short?: boolean; className?: string }) {
  return <span className={cn('money num', className)}>{short ? moneyShort(value) : money(value)}</span>
}

export function MonthNav({ value, onChange, min, max, className }: { value: YearMonth; onChange: (v: YearMonth) => void; min?: YearMonth; max?: YearMonth; className?: string }) {
  const idx = (m: YearMonth) => m.year * 12 + m.month
  const go = (by: number) => {
    const i = idx(value) - 1 + by
    onChange({ year: Math.floor(i / 12), month: (i % 12) + 1 })
  }
  return (
    <div className={cn('inline-flex items-center gap-1 rounded-2xl border border-line bg-surface-2 p-1', className)}>
      <IconButton label="Previous month" className="size-8" disabled={!!min && idx(value) <= idx(min)} onClick={() => go(-1)}>
        <ChevronLeft className="size-4" />
      </IconButton>
      <span className="min-w-28 text-center text-sm font-semibold">{monthLabel(value)}</span>
      <IconButton label="Next month" className="size-8" disabled={!!max && idx(value) >= idx(max)} onClick={() => go(1)}>
        <ChevronRight className="size-4" />
      </IconButton>
    </div>
  )
}

/* -------------------------------- sheet ---------------------------------- */

const openSheets: number[] = []
let sheetSeq = 0

/**
 * A dialog: a bottom sheet on phones, a centred panel on larger screens.
 * Escape and the backdrop close it; the page behind stops scrolling.
 */
export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = 'md',
  dismissable = true,
}: {
  open: boolean
  onClose: () => void
  title?: ReactNode
  subtitle?: ReactNode
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
  dismissable?: boolean
}) {
  const id = useRef(++sheetSeq)
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (!open) return
    const me = id.current
    openSheets.push(me)
    const previous = document.activeElement as HTMLElement | null
    document.documentElement.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dismissable && openSheets[openSheets.length - 1] === me) {
        e.stopPropagation()
        closeRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    // Now, not on the next frame: keys typed in between would reach the page,
    // where "n" opens the Add sheet. The frame after catches a late field.
    const focus = () => {
      const target = panel.current?.querySelector<HTMLElement>('[autofocus], [data-autofocus]')
      ;(target ?? panel.current)?.focus({ preventScroll: true })
    }
    focus()
    requestAnimationFrame(() => {
      const at = document.activeElement
      if (!at || at === panel.current || !panel.current?.contains(at)) focus()
    })
    return () => {
      window.removeEventListener('keydown', onKey)
      openSheets.splice(openSheets.indexOf(me), 1)
      if (!openSheets.length) document.documentElement.style.overflow = ''
      previous?.focus?.({ preventScroll: true })
    }
  }, [open, dismissable])

  if (!open) return null
  const widths = { sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' }
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="presentation">
      <div className="absolute inset-0 animate-fade-in bg-black/60 backdrop-blur-sm" onClick={() => dismissable && onClose()} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        className={cn(
          'relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[28px] border border-line-strong bg-surface shadow-2xl outline-none',
          'animate-sheet sm:animate-pop sm:rounded-[28px]',
          widths[size],
        )}
      >
        <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-line-strong sm:hidden" aria-hidden />
        {(title || dismissable) && (
          <div className="flex items-start gap-3 px-5 pt-3 pb-2 sm:pt-5">
            <div className="min-w-0 flex-1">
              {title && (
                <h2 id={titleId} className="text-xl font-semibold">
                  {title}
                </h2>
              )}
              {subtitle && <p className="mt-0.5 text-sm text-ink-3">{subtitle}</p>}
            </div>
            {dismissable && (
              <IconButton label="Close" onClick={onClose} className="-mr-2 size-9">
                <X className="size-5" />
              </IconButton>
            )}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>
        {footer && <div className="pb-safe border-t border-line bg-surface px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

/* ------------------------------ app hosts -------------------------------- */

export function Toaster() {
  const toasts = useToasts()
  const icon = { success: CheckCircle2, error: XCircle, info: Info, warning: AlertTriangle }
  const tone = { success: 'text-good', error: 'text-bad', info: 'text-info', warning: 'text-warn' }
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6 [body:has([role=dialog])_&]:top-[max(env(safe-area-inset-top),12px)] [body:has([role=dialog])_&]:bottom-auto" aria-live="polite">
      {toasts.map((t) => {
        const Icon = icon[t.kind]
        return (
          <div key={t.id} className="pointer-events-auto flex w-full max-w-md animate-rise items-center gap-3 rounded-2xl border border-line-strong bg-surface-2/95 px-4 py-3 shadow-2xl backdrop-blur-xl">
            <Icon className={cn('size-5 shrink-0', tone[t.kind])} />
            <p className="min-w-0 flex-1 text-sm">{t.message}</p>
            {t.action && (
              <button
                type="button"
                className="shrink-0 rounded-xl px-2.5 py-1 text-sm font-bold text-brand-ink hover:bg-brand/15"
                onClick={() => {
                  t.action!.onClick()
                  dismissToast(t.id)
                }}
              >
                {t.action.label}
              </button>
            )}
            <button type="button" aria-label="Dismiss" className="shrink-0 text-ink-3 hover:text-ink" onClick={() => dismissToast(t.id)}>
              <X className="size-4" />
            </button>
          </div>
        )
      })}
    </div>,
    document.body,
  )
}

export function ConfirmHost() {
  const req = useConfirmRequest()
  return (
    <Sheet open={!!req} onClose={() => settleConfirm(false)} title={req?.title} size="sm">
      {req?.message && <p className="text-sm whitespace-pre-line text-ink-2">{req.message}</p>}
      <div className="mt-5 flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={() => settleConfirm(false)}>
          {req?.cancelLabel ?? 'Cancel'}
        </Button>
        <Button variant={req?.danger ? 'danger' : 'primary'} className="flex-1" data-autofocus onClick={() => settleConfirm(true)}>
          {req?.confirmLabel ?? 'OK'}
        </Button>
      </div>
    </Sheet>
  )
}

export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-3 flex items-center justify-between gap-3', className)}>
      <h2 className="text-base font-semibold text-ink">{children}</h2>
      {action}
    </div>
  )
}
