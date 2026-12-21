import { createContext, useContext, type ReactNode } from 'react'
import { cn } from '@/lib/cn'

/** Set by a page that already shows the card and the title (Settings' folding list). */
export const InsideCard = createContext(false)

/** A Settings card. Feature sections (capture, notifications, …) render one each. */
export function SettingsSection({ id, title, description, children }: { id?: string; title: string; description?: ReactNode; children: ReactNode }) {
  const inside = useContext(InsideCard)
  if (inside)
    return (
      <>
        {description && <p className="mb-4 text-sm text-ink-3">{description}</p>}
        {children}
      </>
    )
  return (
    <section id={id} className="card card-pad scroll-mt-20 animate-rise">
      <h2 className="text-lg font-semibold">{title}</h2>
      {description && <p className="mt-0.5 text-sm text-ink-3">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

export function SettingRow({ title, description, children, className }: { title: ReactNode; description?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-center gap-4 border-t border-line py-3.5 first:border-t-0 first:pt-0 last:pb-0', className)}>
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        {description && <p className="mt-0.5 text-sm text-ink-3">{description}</p>}
      </div>
      {children}
    </div>
  )
}

