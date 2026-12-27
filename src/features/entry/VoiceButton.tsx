import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Mic } from 'lucide-react'
import { cn } from '@/lib/cn'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui'
import { listenOnce, voiceAvailable } from './voice'

/**
 * A mic that listens once and hands back what was heard. Not rendered at all
 * where the browser has no Web Speech API, rather than failing when pressed.
 */
export function VoiceButton({ onHeard, className }: { onHeard: (said: string) => void; className?: string }) {
  const [listening, setListening] = useState(false)
  const stopRef = useRef<() => void>(() => undefined)
  if (!voiceAvailable()) return null

  const start = async () => {
    if (listening) return
    const { result, stop } = listenOnce()
    stopRef.current = stop
    setListening(true)
    try {
      const said = (await result).trim()
      if (!said) toast('Did not catch that', 'warning')
      else onHeard(said)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setListening(false)
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label="Speak an expense"
        title="Speak an expense"
        onClick={start}
        className={cn('grid size-11 shrink-0 place-items-center rounded-2xl bg-surface-2 text-ink-2 transition hover:bg-surface-3 hover:text-ink active:scale-[0.98]', listening && 'bg-bad/20 text-bad', className)}
      >
        <Mic className="size-4.5" />
      </button>
      {listening &&
        createPortal(
          <div className="fixed inset-0 z-[70] grid animate-fade-in place-items-center bg-black/60 backdrop-blur-sm" role="status" aria-live="polite">
            <div className="card flex w-72 animate-pop flex-col items-center gap-3 p-6 text-center">
              <span className="grid size-16 animate-pulse-ring place-items-center rounded-full bg-bad text-bg">
                <Mic className="size-7" />
              </span>
              <p className="text-lg font-medium">Listening…</p>
              <p className="text-sm text-ink-3">Try “four fifty swiggy”</p>
              <Button variant="secondary" size="sm" onClick={() => stopRef.current()}>
                Stop
              </Button>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
