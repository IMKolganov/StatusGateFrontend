import type { DatagateImportResponse, EntityChangeLog } from '../api/client'

/** How often the page asks the server whether a background import/sync has finished. */
export const RUN_POLL_MS = 2000
/** Give up polling after this long (the server treats a silent run as stale after 15 minutes). */
export const RUN_POLL_TIMEOUT_MS = 20 * 60 * 1000

export const IMPORT_BATCH_ENTITY_TYPE = 'datagate_import_batch'

const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

/**
 * Rebuild an import result from the change-log entry the server writes for a batch
 * (counts in `diff`, per-server rows in `after.items`). Returns null when there is no such entry.
 */
export function importResultFromChangeLogs(
  logs: EntityChangeLog[],
  batchId: string,
): DatagateImportResponse | null {
  const entry = logs.find((log) => log.entity_type === IMPORT_BATCH_ENTITY_TYPE)
  if (!entry) return null
  const diff = entry.diff ?? {}
  const rawItems = (entry.after as { items?: unknown } | null | undefined)?.items
  const items = Array.isArray(rawItems) ? (rawItems as DatagateImportResponse['items']) : []
  return {
    items,
    created: num(diff.created),
    updated: num(diff.updated),
    skipped: num(diff.skipped),
    errors: num(diff.errors),
    deactivated: num(diff.deactivated),
    deleted: num(diff.deleted),
    batch_id: batchId,
  }
}

export function summarizeRun(kind: 'import' | 'sync', result: DatagateImportResponse): string {
  const base =
    `${kind === 'sync' ? 'Sync' : 'Import'} finished: ${result.created} created, ${result.updated} updated, ` +
    `${result.skipped} skipped, ${result.deactivated ?? 0} deactivated`
  const deleted = kind === 'import' ? `, ${result.deleted ?? 0} deleted` : ''
  return `${base}${deleted}, ${result.errors} errors${result.batch_id ? ` (batch ${result.batch_id})` : ''}.`
}
