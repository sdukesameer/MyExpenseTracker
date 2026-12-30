import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BellRing } from 'lucide-react'
import { useAuth, useUser } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { toast } from '@/lib/toast'
import type { NotifySettings } from '@/lib/types'
import { Button, Notice, Switch } from '@/components/ui'
import { SettingRow, SettingsSection } from '@/components/Section'
import { disablePush, enablePush, PUSH_STATE_TEXT, testNotification, usePushState } from './push'

const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? 'am' : 'pm'}`

/** Has supabase/notify.sql run? The table is service-role only, so "permission denied" also means yes. */
function useRemindersReady() {
  const user = useUser()
  return useQuery({
    queryKey: ['notify-ready', user.id],
    queryFn: async () => {
      const { error } = await supabase.from('notification_log').select('kind').limit(1)
      return !error || !/does not exist|schema cache|could not find/i.test(error.message)
    },
    staleTime: 10 * 60_000,
  })
}

export function NotificationSettings() {
  const { settings, saveSettings, settingsSynced } = useAuth()
  const { state, status, refresh } = usePushState()
  const ready = useRemindersReady()
  const [busy, setBusy] = useState(false)
  const notify = settings.notify
  const set = (patch: Partial<NotifySettings>) => saveSettings({ notify: { ...notify, ...patch } })

  const toggle = async (on: boolean) => {
    setBusy(true)
    try {
      if (on) await enablePush()
      else await disablePush()
      toast(on ? 'Notifications on for this device' : 'Notifications off for this device', 'success')
    } catch (e) {
      toast((e as Error).message || 'Could not change that', 'error')
    }
    setBusy(false)
    void refresh()
  }

  const fixed = state === 'ios-install' || state === 'unsupported' || state === 'unconfigured' || state === 'checking'
  const missing: string[] = []
  if (!settingsSynced) missing.push('the cross-device settings column (run supabase/notify.sql — it adds it)')
  if (ready.data === false) missing.push('supabase/notify.sql (./scripts/db apply notify)')
  if (status.deployed && !status.push) missing.push('VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in Netlify (node scripts/vapid-keys.mjs)')

  return (
    <SettingsSection title="Notifications" description="Pushes to your phone or computer, even when the app is closed">
      <SettingRow title="Notify me on this device" description={PUSH_STATE_TEXT[state]}>
        <Switch checked={state === 'on'} disabled={fixed || busy} onChange={toggle} label="Notify me on this device" />
      </SettingRow>
      <SettingRow title="Send a test" description="Shows a notification from this device right now, to check it can">
        <Button
          size="sm"
          variant="secondary"
          icon={<BellRing className="size-4" />}
          disabled={state === 'unsupported' || state === 'ios-install'}
          onClick={() => testNotification().catch((e) => toast((e as Error).message, 'error'))}
        >
          Test
        </Button>
      </SettingRow>

      <div className="mt-2 border-t border-line pt-4">
        <p className="label">What to send</p>
        <p className="mb-2 text-sm text-ink-3">Every device you turned on above gets these. Captured bank payments always notify as they arrive.</p>
        {missing.length > 0 && (
          <Notice tone="warn" className="mb-3">
            Scheduled reminders need {missing.join('; ')}. Until then they are saved but not sent.
          </Notice>
        )}
        <SettingRow title="Payments waiting" description="How many captured payments you still have to file, and their total">
          <Switch checked={notify.pending} onChange={(v) => set({ pending: v })} label="Payments waiting" />
        </SettingRow>
        <SettingRow title="Daily reminder" description="A nudge at the time below if you have logged nothing that day">
          <Switch checked={notify.daily} onChange={(v) => set({ daily: v })} label="Daily reminder" />
        </SettingRow>
        <SettingRow title="Reminder time" description="India time. Everything in this list arrives at this time.">
          <select className="field w-auto py-2" value={notify.hour} onChange={(e) => set({ hour: Number(e.target.value) })} aria-label="Reminder time">
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {hourLabel(h)}
              </option>
            ))}
          </select>
        </SettingRow>
        <SettingRow title="Budget alerts" description="When spending crosses one of your alert levels (Budget → Alerts)">
          <Switch checked={notify.budget} onChange={(v) => set({ budget: v })} label="Budget alerts" />
        </SettingRow>
        <SettingRow title="Recurring expenses due" description="On the morning a rent, EMI or subscription falls due">
          <Switch checked={notify.recurring} onChange={(v) => set({ recurring: v })} label="Recurring expenses due" />
        </SettingRow>
        <SettingRow title="Weekly summary" description="Sunday: what the week cost, against the week before">
          <Switch checked={notify.weekly} onChange={(v) => set({ weekly: v })} label="Weekly summary" />
        </SettingRow>
      </div>
    </SettingsSection>
  )
}
