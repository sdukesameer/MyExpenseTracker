import { useState } from 'react'
import { DatabaseBackup, FileDown, FileSpreadsheet, FileUp } from 'lucide-react'
import { useAuth, useUser } from '@/lib/auth'
import { useBudgets, useExpenses } from '@/lib/data'
import { toast } from '@/lib/toast'
import { errorMessage } from '@/lib/supabase'
import { splitISO } from '@/lib/dates'
import { Button } from '@/components/ui'
import { SettingRow, SettingsSection } from '@/components/Section'
import { PRESETS, rangeOf, type RangePreset } from '@/features/activity/filters'
import { buildExportMatrix, downloadBlob, exportFilename, writeXlsx } from './export'
import { sampleCsv } from './importer'
import { downloadBackup } from './backup'
import { ImportSheet } from './ImportSheet'

/** Settings → Import & export. */
export function DataSettings() {
  const user = useUser()
  const { settings } = useAuth()
  const { expenses } = useExpenses()
  const { budgetFor } = useBudgets()
  const [importing, setImporting] = useState(false)
  const [preset, setPreset] = useState<RangePreset>('month')
  const [custom, setCustom] = useState({ from: '', to: '' })
  const [busy, setBusy] = useState<'xlsx' | 'json' | null>(null)

  const exportRange = async () => {
    const { from, to } = rangeOf({ preset, ...custom })
    const rows = expenses.filter((e) => !e.pending && (!from || e.date >= from) && (!to || e.date <= to))
    if (!rows.length) return toast('No expenses in that range', 'warning')
    const a = splitISO(from), b = splitISO(to)
    const budget = a && b && a.year === b.year && a.month === b.month ? budgetFor(a.year, a.month) : null
    setBusy('xlsx')
    try {
      await writeXlsx(buildExportMatrix(rows, { trackBilling: settings.trackBilling, from, to, budget }), exportFilename({ from, to, trackBilling: settings.trackBilling }))
      toast(`${rows.length} expenses exported`, 'success')
    } catch (e) {
      toast(`Export failed: ${errorMessage(e)}`, 'error')
    } finally {
      setBusy(null)
    }
  }

  const backup = async () => {
    setBusy('json')
    try {
      const n = await downloadBackup(user, settings)
      toast(`${n} expenses backed up`, 'success')
    } catch (e) {
      toast(`Backup failed: ${errorMessage(e)}`, 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <SettingsSection title="Import & export" description="Bring in a spreadsheet, take your data out, or keep a full backup.">
      <SettingRow title="Import expenses" description="A spreadsheet, cells pasted from Excel, or a grid you type into. Checked before anything is saved.">
        <Button size="sm" icon={<FileUp className="size-4" />} onClick={() => setImporting(true)}>
          Import
        </Button>
      </SettingRow>
      <SettingRow
        title="Sample file"
        description="The columns the importer reads, with one example row."
      >
        <Button
          size="sm"
          variant="secondary"
          icon={<FileDown className="size-4" />}
          onClick={() => downloadBlob(new Blob([sampleCsv(settings.trackBilling)], { type: 'text/csv' }), 'expense_import_sample.csv')}
        >
          CSV
        </Button>
      </SettingRow>
      <div className="border-t border-line py-3.5">
        <p className="font-medium">Export to Excel</p>
        <p className="mt-0.5 text-sm text-ink-3">With a total, and the budget lines when the range is one month. For a filtered export, use Export on the Activity page.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select className="field w-auto" value={preset} onChange={(e) => setPreset(e.target.value as RangePreset)} aria-label="Range to export">
            {PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          {preset === 'custom' && (
            <>
              <input className="field w-auto" type="date" aria-label="From" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
              <input className="field w-auto" type="date" aria-label="To" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
            </>
          )}
          <Button size="sm" variant="secondary" icon={<FileSpreadsheet className="size-4" />} loading={busy === 'xlsx'} onClick={exportRange}>
            Download .xlsx
          </Button>
        </div>
      </div>
      <SettingRow title="Full backup" description="Everything in your account — expenses, categories, budgets, recurring rules and settings — as one JSON file.">
        <Button size="sm" variant="secondary" icon={<DatabaseBackup className="size-4" />} loading={busy === 'json'} onClick={backup}>
          Backup
        </Button>
      </SettingRow>
      {importing && <ImportSheet open onClose={() => setImporting(false)} />}
    </SettingsSection>
  )
}
