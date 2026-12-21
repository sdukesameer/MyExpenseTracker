import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/cn'

/** Your photo, or your initial until there is one. */
export function Avatar({ className }: { className?: string }) {
  const { settings, displayName } = useAuth()
  if (settings.photo) return <img src={settings.photo} alt="" className={cn('shrink-0 rounded-xl object-cover', className)} />
  return (
    <span aria-hidden className={cn('grid shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand to-brand-2 font-bold text-white', className)}>
      {displayName.charAt(0).toUpperCase()}
    </span>
  )
}
