/** The mark: a wallet with a note tucked in. Same drawing as public/icon.svg; change both. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="18" fill="#ffc247" />
      <path d="M20 18l20-7a3 3 0 0 1 4 3v4z" fill="#ff6a3d" />
      <path d="M13 24a6 6 0 0 1 6-6h26a5 5 0 0 1 5 5v22a6 6 0 0 1-6 6H19a6 6 0 0 1-6-6z" fill="#3b1d6e" />
      <path d="M39 29h14v11H39a5.5 5.5 0 0 1 0-11z" fill="#fff" />
      <circle cx="40.5" cy="34.5" r="2.2" fill="#ff6a3d" />
    </svg>
  )
}
