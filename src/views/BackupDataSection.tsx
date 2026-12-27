import { useRef, useState } from 'react'
import {
  BackupParseError,
  exportToFile,
  importBackup,
  type ImportReport,
} from '../data/backup'
import type { StorageRepository } from '../data/repository'

export interface BackupDataSectionProps {
  /** Persistence layer; export gathers every profile from it. */
  repository: StorageRepository
  /** Called after a successful import so the host view reloads. */
  onImported?: () => void
}

function formatImportReport(report: ImportReport): string {
  const parts = [
    `Added ${report.boutsAdded} ${report.boutsAdded === 1 ? 'bout' : 'bouts'}`,
    `skipped ${report.boutsSkippedDuplicate} duplicate ${
      report.boutsSkippedDuplicate === 1 ? 'bout' : 'bouts'
    }`,
    `added ${report.profilesAdded} ${
      report.profilesAdded === 1 ? 'profile' : 'profiles'
    }`,
    `kept ${report.profilesKept} existing ${
      report.profilesKept === 1 ? 'profile' : 'profiles'
    }`,
    `restored ${report.sheetsRestored} ${
      report.sheetsRestored === 1 ? 'sheet' : 'sheets'
    }`,
    `skipped ${report.sheetsSkippedLive} ${
      report.sheetsSkippedLive === 1 ? 'sheet' : 'sheets'
    } with a live sheet`,
    `skipped ${report.skippedRecords} other records`,
  ]
  let summary = `Import complete: ${parts.join(', ')}.`
  if (report.unknownProfiles.length > 0) {
    summary += ` Unknown profiles skipped: ${report.unknownProfiles.join(', ')}.`
  }
  return summary
}

/**
 * Backup & data (task 5.5): the only backup v1 has, placed under
 * history. Export gathers every profile, its settings, in-progress
 * sheets, and history into one JSON file through the data layer
 * (`exportToFile` / `downloadExport`, task 2.4). Import reads the
 * chosen file and merges it with `importBackup`, which is idempotent
 * by bout id and never overwrites a live sheet — so importing the
 * same file twice adds no duplicates. The host view is told via
 * `onImported` after a successful import so its history list reloads
 * from storage and reflects the merge.
 */
export default function BackupDataSection({
  repository,
  onImported,
}: BackupDataSectionProps) {
  const [isExporting, setIsExporting] = useState(false)
  const [isImporting, setIsImporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exportStatus, setExportStatus] = useState<string | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [importStatus, setImportStatus] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  async function handleExport(): Promise<void> {
    setIsExporting(true)
    setExportError(null)
    setExportStatus(null)
    try {
      const backup = await exportToFile(repository)
      setExportStatus(
        `Backup exported: ${backup.profiles.length} ${
          backup.profiles.length === 1 ? 'profile' : 'profiles'
        }, ${backup.sheets.length} ${
          backup.sheets.length === 1 ? 'sheet' : 'sheets'
        }, and ${backup.bouts.length} ${
          backup.bouts.length === 1 ? 'bout' : 'bouts'
        }.`,
      )
    } catch {
      setExportError('Could not export a backup. Please try again.')
    } finally {
      setIsExporting(false)
    }
  }

  async function handleImportFile(file: File): Promise<void> {
    setIsImporting(true)
    setImportError(null)
    setImportStatus(null)
    try {
      const report = await importBackup(repository, await file.text())
      setImportStatus(formatImportReport(report))
      onImported?.()
    } catch (error) {
      setImportError(
        error instanceof BackupParseError
          ? `Import failed: ${error.message} Nothing was imported.`
          : 'Could not import that backup. Please try again.',
      )
    } finally {
      setIsImporting(false)
    }
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0]
    // Reset immediately so choosing the same file again (e.g. a
    // duplicate-free re-import check) fires `change` again.
    event.target.value = ''
    if (file !== undefined) void handleImportFile(file)
  }

  return (
    <section aria-labelledby="backup-heading" className="backup-data">
      <h3 id="backup-heading">Backup &amp; data</h3>
      <p>
        Export a single JSON file with every profile&apos;s settings, in-progress
        sheets, and history. Importing merges a backup by bout id, so
        importing the same file twice creates no duplicates, and a live
        in-progress sheet is never overwritten.
      </p>
      <div>
        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={isExporting}
        >
          {isExporting ? 'Exporting…' : 'Export backup'}
        </button>{' '}
        <label htmlFor="backup-file">Import backup</label>{' '}
        <input
          ref={fileInputRef}
          id="backup-file"
          type="file"
          accept="application/json,.json"
          onChange={handleFileChange}
          disabled={isImporting}
        />
      </div>
      {exportError !== null ? <p role="alert">{exportError}</p> : null}
      {exportStatus !== null ? <p role="status">{exportStatus}</p> : null}
      {importError !== null ? <p role="alert">{importError}</p> : null}
      {importStatus !== null ? <p role="status">{importStatus}</p> : null}
    </section>
  )
}
