/** The mark: a piggy bank with a coin going in. Same drawing as public/icon.svg; change both. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="18" fill="#ff8fb1" />
      <path d="M20 26l-1-8 8 4z" fill="#8a1c4a" />
      <rect x="21" y="42" width="6" height="10" rx="2" fill="#8a1c4a" />
      <rect x="37" y="42" width="6" height="10" rx="2" fill="#8a1c4a" />
      <path d="M50 31c4 0 4-5 1.5-5.5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <ellipse cx="33" cy="34" rx="18" ry="13.5" fill="#fff" />
      <rect x="11" y="30" width="9" height="9" rx="3" fill="#fff" />
      <circle cx="22.5" cy="30.5" r="2" fill="#8a1c4a" />
      <path d="M30 25h8" stroke="#8a1c4a" strokeWidth="3" strokeLinecap="round" />
      <circle cx="34" cy="14.5" r="5" fill="#ffd84d" />
    </svg>
  )
}
