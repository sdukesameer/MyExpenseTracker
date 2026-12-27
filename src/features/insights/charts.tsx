/* ---------------------------------------------------------------------------
   Hand-written SVG charts. No chart library: these are the few shapes the app
   needs, they inherit the theme's tokens (so light/dark just work), and they
   stay tiny. Each one measures its own width and redraws on resize.
   Tooltips follow the pointer on a mouse and the finger on touch.
   --------------------------------------------------------------------------- */

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { moneyCompact, moneyShort } from '@/lib/money'

function useWidth<T extends HTMLElement>(fallback = 600) {
  const ref = useRef<T>(null)
  const [w, setW] = useState(fallback)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setW(Math.max(120, Math.floor(entry.contentRect.width))))
    ro.observe(el)
    setW(Math.max(120, Math.floor(el.getBoundingClientRect().width)))
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

/** "Nice" axis ticks: 0, step, 2·step… covering max. */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1]
  const raw = max / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const out: number[] = []
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(v)
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + step)
  return out
}

/** Text drawn over lines or bubbles keeps a rim of the card's colour, so it stays readable. */
const HALO = { paintOrder: 'stroke', stroke: 'var(--color-surface)', strokeWidth: 4, strokeLinejoin: 'round' } as const

/** Whether to label point i of n: every `every`-th, plus the last, never two side by side. */
export const showLabel = (i: number, n: number, every: number) => i === n - 1 || (i % every === 0 && n - 1 - i >= every)

function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  // Measured, so a long one near an edge stays inside the chart on a phone.
  const ref = useRef<HTMLDivElement>(null)
  const [half, setHalf] = useState(80)
  useLayoutEffect(() => {
    if (ref.current) setHalf(ref.current.offsetWidth / 2)
  }, [children])
  const left = half * 2 >= width ? width / 2 : Math.min(Math.max(x, half), width - half)
  return (
    <div
      ref={ref}
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-xl border border-line-strong bg-surface-2/95 px-2.5 py-1.5 text-xs whitespace-nowrap shadow-xl backdrop-blur"
      style={{ left, top: Math.max(y - 8, 40) }}
    >
      {children}
    </div>
  )
}

/* -------------------------------- donut ---------------------------------- */

export interface Slice {
  label: string
  value: number
  color: string
  icon?: ReactNode
}

export function Donut({
  data,
  size = 200,
  thickness = 24,
  active,
  onSelect,
  center,
}: {
  data: Slice[]
  size?: number
  thickness?: number
  active?: string | null
  onSelect?: (label: string | null) => void
  center?: ReactNode
}) {
  const [hover, setHover] = useState<string | null>(null)
  const total = data.reduce((a, d) => a + d.value, 0)
  const r = size / 2 - thickness / 2 - 5
  const c = 2 * Math.PI * r
  const gap = data.length > 1 ? 3 : 0
  let offset = 0
  const focus = hover ?? active ?? null
  const shown = focus ? data.find((d) => d.label === focus) : null
  return (
    <div className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" role="img" aria-label="Spending by category">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-surface-3)" strokeWidth={thickness} />
        {total > 0 &&
          data.map((d) => {
            const len = (d.value / total) * c
            const dash = Math.max(0.6, len - gap)
            const el = (
              <circle
                key={d.label}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={d.color}
                strokeWidth={focus === d.label ? thickness + 6 : thickness}
                strokeDasharray={`${dash} ${c - dash}`}
                strokeDashoffset={-offset}
                opacity={focus && focus !== d.label ? 0.3 : 1}
                className="cursor-pointer transition-opacity duration-200"
                onMouseEnter={() => setHover(d.label)}
                onMouseLeave={() => setHover(null)}
                onClick={() => onSelect?.(active === d.label ? null : d.label)}
              >
                <title>{`${d.label}: ${moneyShort(d.value)}`}</title>
              </circle>
            )
            offset += len
            return el
          })}
      </svg>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
        {shown ? (
          <div className="max-w-[60%]">
            <div className="flex justify-center text-ink-2">{shown.icon}</div>
            <p className="mt-1 truncate text-xs font-medium text-ink-2">{shown.label}</p>
            <p className="money num font-display text-lg font-medium">{moneyShort(shown.value)}</p>
            <p className="text-xs text-ink-3">{total ? ((shown.value / total) * 100).toFixed(1) : 0}%</p>
          </div>
        ) : (
          center
        )}
      </div>
    </div>
  )
}

/* ------------------------------ line / area ------------------------------ */

export interface Series {
  label: string
  values: (number | null)[]
  color: string
  dashed?: boolean
  fill?: boolean
}

/**
 * Lines over a shared x axis (days of a month, or dates). `labels[i]` names
 * point i in the tooltip. An optional horizontal `reference` line (the budget).
 */
export function LineChart({
  labels,
  series,
  height = 240,
  reference,
  xTick = (_l, i) => String(i + 1),
}: {
  labels: string[]
  series: Series[]
  height?: number
  reference?: { value: number; label: string } | null
  xTick?: (label: string, i: number) => string
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const pad = { l: 44, r: 12, t: 16, b: 26 }
  const n = labels.length
  const max = Math.max(1, reference?.value ?? 0, ...series.flatMap((s) => s.values.map((v) => v ?? 0)))
  const ticks = niceTicks(max)
  const top = ticks[ticks.length - 1]
  const x = (i: number) => pad.l + (n <= 1 ? (width - pad.l - pad.r) / 2 : (i / (n - 1)) * (width - pad.l - pad.r))
  const y = (v: number) => pad.t + (1 - v / top) * (height - pad.t - pad.b)
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(width / 52))))
  const uid = useId().replace(/\W/g, '')

  const paths = series.map((s) => {
    let d = ''
    let lastI = -1
    let firstI = -1
    s.values.forEach((v, i) => {
      if (v === null || v === undefined) return
      d += `${firstI < 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
      if (firstI < 0) firstI = i
      lastI = i
    })
    const area = lastI >= 0 && s.fill ? `${d}L${x(lastI).toFixed(1)},${y(0)}L${x(firstI).toFixed(1)},${y(0)}Z` : ''
    return { d, area, lastI }
  })

  const onMove = (clientX: number, rect: DOMRect) => {
    if (n < 1) return
    const rel = clientX - rect.left - pad.l
    const i = n <= 1 ? 0 : Math.round((rel / (width - pad.l - pad.r)) * (n - 1))
    setHover(Math.max(0, Math.min(n - 1, i)))
  }

  return (
    <div ref={ref} className="relative w-full select-none" style={{ height }}>
      <svg
        width={width}
        height={height}
        className="touch-pan-y overflow-visible"
        onMouseMove={(e) => onMove(e.clientX, e.currentTarget.getBoundingClientRect())}
        onMouseLeave={() => setHover(null)}
        onTouchStart={(e) => onMove(e.touches[0].clientX, e.currentTarget.getBoundingClientRect())}
        onTouchMove={(e) => onMove(e.touches[0].clientX, e.currentTarget.getBoundingClientRect())}
        onTouchEnd={() => setTimeout(() => setHover(null), 1600)}
      >
        <defs>
          {series.map((s, i) => (
            <linearGradient key={i} id={`lc-${uid}-${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={s.color} stopOpacity="0.14" />
              <stop offset="1" stopColor={s.color} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke="var(--color-line)" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="fill-ink-3 text-[11px]">
              {moneyCompact(t)}
            </text>
          </g>
        ))}
        {labels.map((l, i) =>
          showLabel(i, n, every) ? (
            <text key={i} x={x(i)} y={height - 6} textAnchor="middle" className="fill-ink-3 text-[11px]">
              {xTick(l, i)}
            </text>
          ) : null,
        )}
        {reference && reference.value > 0 && (
          <g>
            <line x1={pad.l} x2={width - pad.r} y1={y(reference.value)} y2={y(reference.value)} stroke="var(--color-bad)" strokeDasharray="6 5" strokeWidth={1.5} opacity={0.75} />
          </g>
        )}
        {series.map((s, i) => (
          <g key={s.label}>
            {paths[i].area && <path d={paths[i].area} fill={`url(#lc-${uid}-${i})`} />}
            <path
              d={paths[i].d}
              fill="none"
              stroke={s.color}
              strokeWidth={s.dashed ? 1.75 : 2.5}
              strokeDasharray={s.dashed ? '4 5' : undefined}
              strokeLinejoin="round"
              strokeLinecap="round"
              opacity={s.dashed ? 0.75 : 1}
            />
            {paths[i].lastI >= 0 && !s.dashed && (
              <circle cx={x(paths[i].lastI)} cy={y(s.values[paths[i].lastI] ?? 0)} r={4.5} fill={s.color} stroke="var(--color-surface)" strokeWidth={2} />
            )}
          </g>
        ))}
        {reference && reference.value > 0 && (
          <text x={pad.l + 6} y={y(reference.value) - 6} className="fill-bad text-[11px] font-medium" style={HALO}>
            {reference.label}
          </text>
        )}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={height - pad.b} stroke="var(--color-line-strong)" />
            {series.map((s) =>
              s.values[hover] !== null && s.values[hover] !== undefined ? (
                <circle key={s.label} cx={x(hover)} cy={y(s.values[hover]!)} r={4} fill={s.color} stroke="var(--color-surface)" strokeWidth={2} />
              ) : null,
            )}
          </g>
        )}
      </svg>
      {hover !== null && (
        <Tooltip x={x(hover)} y={pad.t + 40} width={width}>
          <p className="mb-0.5 font-medium">{labels[hover]}</p>
          {series.map((s) =>
            s.values[hover] !== null && s.values[hover] !== undefined ? (
              <p key={s.label} className="flex items-center gap-1.5 text-ink-2">
                <span className="size-2 rounded-full" style={{ background: s.color }} />
                {s.label}: <span className="money num font-medium text-ink">{moneyShort(s.values[hover])}</span>
              </p>
            ) : null,
          )}
        </Tooltip>
      )}
    </div>
  )
}

/* ---------------------------------- bars --------------------------------- */

export interface Bar {
  label: string
  /** Stacked segments, bottom first. */
  segments: { value: number; color: string; label?: string }[]
  highlight?: boolean
  /** Longer name for the tooltip. */
  title?: string
}

export function BarChart({ data, height = 220, onSelect }: { data: Bar[]; height?: number; onSelect?: (i: number) => void }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const pad = { l: 44, r: 8, t: 14, b: 26 }
  const totals = data.map((d) => d.segments.reduce((a, s) => a + s.value, 0))
  const ticks = niceTicks(Math.max(1, ...totals))
  const top = ticks[ticks.length - 1]
  const inner = width - pad.l - pad.r
  const slot = inner / Math.max(1, data.length)
  const bw = Math.max(4, Math.min(40, slot * 0.62))
  const y = (v: number) => pad.t + (1 - v / top) * (height - pad.t - pad.b)
  const every = Math.max(1, Math.ceil((Math.max(3, ...data.map((d) => d.label.length)) * 6.2 + 8) / slot))
  return (
    <div ref={ref} className="relative w-full select-none" style={{ height }}>
      <svg width={width} height={height} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke="var(--color-line)" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="fill-ink-3 text-[11px]">
              {moneyCompact(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = pad.l + slot * i + slot / 2
          let acc = 0
          const lastNonZero = d.segments.map((s) => s.value > 0).lastIndexOf(true)
          return (
            <g
              key={i}
              className="cursor-pointer"
              onMouseEnter={() => setHover(i)}
              onClick={() => {
                setHover(i)
                onSelect?.(i)
              }}
            >
              <rect x={cx - slot / 2} y={pad.t} width={slot} height={height - pad.t - pad.b} fill="transparent" />
              {d.segments.map((s, j) => {
                const yy = y(acc + s.value)
                const h = Math.max(0, y(acc) - yy)
                acc += s.value
                const r = j === lastNonZero ? Math.min(6, bw / 3, h) : 0
                // Rounded top corners only.
                const path = `M${cx - bw / 2},${yy + h}V${yy + r}Q${cx - bw / 2},${yy} ${cx - bw / 2 + r},${yy}H${cx + bw / 2 - r}Q${cx + bw / 2},${yy} ${cx + bw / 2},${yy + r}V${yy + h}Z`
                return (
                  <path
                    key={j}
                    d={path}
                    fill={s.color}
                    opacity={hover === null ? (d.highlight === false ? 0.8 : 1) : hover === i ? 1 : 0.35}
                    className="transition-opacity"
                  />
                )
              })}
              {showLabel(i, data.length, every) && (
                <text x={cx} y={height - 8} textAnchor="middle" className={cn('text-[11px]', d.highlight ? 'fill-ink font-medium' : 'fill-ink-3')}>
                  {d.label}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      {hover !== null && data[hover] && (
        <Tooltip x={pad.l + slot * hover + slot / 2} y={y(totals[hover])} width={width}>
          <p className="font-medium">
            {data[hover].title ?? data[hover].label}: <span className="money num">{moneyShort(totals[hover])}</span>
          </p>
          {data[hover].segments.length > 1 &&
            data[hover].segments.map((s, j) => (
              <p key={j} className="flex items-center gap-1.5 text-ink-2">
                <span className="size-2 rounded-full" style={{ background: s.color }} />
                {s.label}: <span className="money num">{moneyShort(s.value)}</span>
              </p>
            ))}
        </Tooltip>
      )}
    </div>
  )
}

/** Horizontal bars with labels: categories, notes. Ranked, so the first carries the accent. */
export function HBars({
  data,
  onSelect,
  active,
}: {
  data: { label: string; value: number; icon?: ReactNode; sub?: string }[]
  onSelect?: (label: string) => void
  active?: string | null
}) {
  const max = Math.max(1, ...data.map((d) => d.value))
  return (
    <div className="space-y-3">
      {data.map((d, i) => {
        const body = (
          <>
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="flex min-w-0 items-center gap-1.5">
                {d.icon && <span aria-hidden className="text-ink-3">{d.icon}</span>}
                <span className="truncate font-medium">{d.label}</span>
                {d.sub && <span className="shrink-0 text-xs text-ink-3">{d.sub}</span>}
              </span>
              <span className="money num shrink-0 font-medium">{moneyShort(d.value)}</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-xs bg-surface-3">
              <div className={cn('h-full', i ? 'bg-ink-3' : 'bg-brand')} style={{ width: `${(d.value / max) * 100}%` }} />
            </div>
          </>
        )
        return onSelect ? (
          <button key={d.label} type="button" onClick={() => onSelect(d.label)} className={cn('block w-full text-left transition', active && active !== d.label && 'opacity-40')}>
            {body}
          </button>
        ) : (
          <div key={d.label}>{body}</div>
        )
      })}
    </div>
  )
}

/* -------------------------------- bubble --------------------------------- */

/** Categories as bubbles: x = how often, y = average amount, size = total. */
export function BubbleChart({ data, height = 260 }: { data: { label: string; count: number; average: number; total: number; color: string }[]; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  // Room for the largest bubble at either end, so none covers the axis numbers.
  const R = width < 420 ? 16 : 24
  const pad = { l: 48, r: R + 8, t: R + 8, b: 30 + R / 2 }
  const xTicks = niceTicks(Math.max(1, ...data.map((d) => d.count))).filter(Number.isInteger)
  const yTicks = niceTicks(Math.max(1, ...data.map((d) => d.average)))
  const xTop = xTicks[xTicks.length - 1]
  const yTop = yTicks[yTicks.length - 1]
  const tMax = Math.max(1, ...data.map((d) => d.total))
  const x = (v: number) => pad.l + R + (v / xTop) * (width - pad.l - R - pad.r)
  const y = (v: number) => pad.t + (1 - v / yTop) * (height - pad.t - pad.b)
  const r = (v: number) => 6 + Math.sqrt(v / tMax) * R
  return (
    <div ref={ref} className="relative w-full select-none" style={{ height }}>
      <svg width={width} height={height} onMouseLeave={() => setHover(null)} className="overflow-visible">
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke="var(--color-line)" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="fill-ink-3 text-[11px]">
              {moneyCompact(t)}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t} x={x(t)} y={height - 10} textAnchor="middle" className="fill-ink-3 text-[11px]">
            {t}×
          </text>
        ))}
        {data.map((d, i) => (
          <circle
            key={d.label}
            cx={x(d.count)}
            cy={y(d.average)}
            r={r(d.total)}
            fill={d.color}
            fillOpacity={hover === null || hover === i ? 0.5 : 0.15}
            stroke={d.color}
            strokeWidth={2}
            onMouseEnter={() => setHover(i)}
            onClick={() => setHover(i)}
            className="cursor-pointer transition-opacity"
          />
        ))}
      </svg>
      {hover !== null && data[hover] && (
        <Tooltip x={x(data[hover].count)} y={y(data[hover].average) - r(data[hover].total)} width={width}>
          <p className="font-medium">{data[hover].label}</p>
          <p className="text-ink-2">
            {data[hover].count}× · avg <span className="money num">{moneyShort(data[hover].average)}</span> · <span className="money num">{moneyShort(data[hover].total)}</span>
          </p>
        </Tooltip>
      )}
    </div>
  )
}

/* -------------------------------- heatmap -------------------------------- */

/** The accent, stronger with spend. Skips the middle shades, where neither light nor dark numbers can be read. */
export const heatShade = (level: number) => `color-mix(in oklab, var(--color-brand) ${Math.round(level < 0.5 ? 18 + level * 60 : 70 + (level - 0.5) * 60)}%, var(--color-surface-3))`

/** A month calendar shaded by spend. Blank days are the ones with nothing logged. */
export function Heatmap({
  year,
  month,
  daily,
  levelOf,
  isFuture,
  isToday,
}: {
  year: number
  month: number
  daily: number[]
  levelOf: (v: number) => number
  isFuture: (day: number) => boolean
  isToday: (day: number) => boolean
}) {
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  const cells: (number | null)[] = [...Array(firstWeekday).fill(null), ...daily.map((_, i) => i + 1)]
  return (
    <div>
      <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium text-ink-3">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {cells.map((day, i) => {
          if (day === null) return <span key={`b${i}`} />
          const v = daily[day - 1]
          const future = isFuture(day)
          return (
            <div
              key={day}
              title={future ? undefined : `${day}: ${v ? moneyShort(v) : 'nothing logged'}`}
              className={cn(
                'grid aspect-square place-items-center rounded-lg text-[11px] font-medium',
                future ? 'border border-dashed border-line text-ink-3' : v ? (levelOf(v) < 0.5 ? 'text-ink' : 'text-on-brand') : 'border border-line text-ink-3',
                isToday(day) && 'ring-2 ring-ink ring-offset-2 ring-offset-surface',
              )}
              style={v && !future ? { background: heatShade(levelOf(v)) } : undefined}
            >
              {day}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span
            className="h-[3px] w-4 rounded-full"
            style={{ background: i.dashed ? `repeating-linear-gradient(90deg, ${i.color} 0 4px, transparent 4px 7px)` : i.color }}
          />
          {i.label}
        </span>
      ))}
    </div>
  )
}
