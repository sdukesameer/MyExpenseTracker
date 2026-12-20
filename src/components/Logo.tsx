import { useId } from 'react'

/** The mark: a rupee stroke rising out of a rounded tile, like a spend line on a chart. */
export function Logo({ className }: { className?: string }) {
  const id = useId()
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7c6cff" />
          <stop offset="1" stopColor="#c056ff" />
        </linearGradient>
        <radialGradient id={`${id}h`} cx="0.25" cy="0.15" r="0.9">
          <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="0.6" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill={`url(#${id}g)`} />
      <rect width="64" height="64" rx="18" fill={`url(#${id}h)`} />
      <path d="M22 19h21M22 27h21M28 19c9 0 11 4 11 8s-3 8-11 8h-4l15 13" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
