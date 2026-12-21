import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BellOff, X } from 'lucide-react'
import { useCaptured, useCaptureSeen, SOURCES } from './api'
import { quietSources } from './shops'
import { readDevicePref, writeDevicePref } from '@/lib/settings'

const SNOOZE_DAYS = 7
const FIX: Record<string, string> = {
  sms: 'Check that the phone automation is still on.',
  email: 'Check the Gmail script still has its trigger.',
}

/**
 * A forwarder that used to send and has stopped. A dead automation fails
 * silently, and the only other sign is a month that looks too cheap.
 */
export function QuietNotice() {
  const { available } = useCaptured()
  const { seen } = useCaptureSeen(available)
  const [snoozed, setSnoozed] = useState<Record<string, string>>(() => readDevicePref('captureQuietSnooze', {}))
  const quiet = quietSources(seen, snoozed)
  if (!available || !quiet.length) return null

  const snooze = (source: string) => {
    const next = { ...snoozed, [source]: new Date(Date.now() + SNOOZE_DAYS * 86400e3).toISOString() }
    writeDevicePref('captureQuietSnooze', next)
    setSnoozed(next)
  }

  return (
    <>
      {quiet.map(({ source, days }) => (
        <section key={source} className="flex animate-rise items-start gap-3 rounded-3xl border border-warn/30 bg-warn/8 p-4 text-sm" role="status">
          <BellOff className="mt-0.5 size-5 shrink-0 text-warn" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">
              Nothing from {source === 'sms' ? 'your bank SMS' : (SOURCES[source] ?? source)} for {days} days
            </p>
            <p className="text-ink-2">
              {FIX[source] ?? 'Check that it is still running.'}{' '}
              <Link to="/settings#capture" className="font-semibold text-brand-ink hover:underline">
                Open Auto-capture
              </Link>
            </p>
          </div>
          <button type="button" aria-label={`Hide for ${SNOOZE_DAYS} days`} title={`Hide for ${SNOOZE_DAYS} days`} onClick={() => snooze(source)} className="-m-2 p-2 text-ink-3 hover:text-ink">
            <X className="size-4" />
          </button>
        </section>
      ))}
    </>
  )
}
