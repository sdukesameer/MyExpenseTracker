import type { ReactNode } from 'react'

/** Wraps each case-insensitive occurrence of `term` in a <mark>. React escapes the rest. */
export function highlighter(term: string): ((text: string) => ReactNode) | undefined {
  const t = term.trim()
  if (!t) return undefined
  const re = new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi')
  return (text: string) =>
    String(text)
      .split(re)
      .map((part, i) =>
        i % 2 ? (
          <mark key={i} className="rounded bg-warn/30 px-0.5 text-ink">
            {part}
          </mark>
        ) : (
          part
        ),
      )
}
