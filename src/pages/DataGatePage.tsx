import { type FormEvent, useEffect, useMemo, useState } from 'react'
import {
  api,
  ApiError,
  type DatagateImportResponse,
  type DatagateIntegration,
  type DatagatePreview,
  type EntityChangeLog,
  type Project,
} from '../api/client'
import { canManageCatalog, isAdmin } from '../auth/roles'
import { useAuth } from '../auth/useAuth'
import { AdminLayout } from '../components/AdminLayout'
import './admin.css'

type Step = 'credentials' | 'preview' | 'result'
type BusyAction = 'save' | 'test' | 'preview' | 'import' | 'sync' | null

const defaultCreds = {
  base_url: 'https://api.datagateapp.com',
  client_id: '',
  client_secret: '',
  monitor_cn_prefix: 'statusgate',
  is_enabled: true,
  auto_sync_enabled: false,
  auto_sync_interval_hours: 24,
  auto_sync_import_new: false,
  auto_sync_deactivate_removed: false,
}

function actionTone(action: string): 'ok' | 'warn' | 'error' | 'muted' {
  if (action === 'error' || action.startsWith('error')) return 'error'
  if (action === 'deleted') return 'warn'
  if (
    action === 'skipped_new' ||
    action === 'skipped_inactive' ||
    action.includes('skipped')
  ) {
    return 'warn'
  }
  if (
    action === 'created' ||
    action === 'deactivated' ||
    action.includes('synced') ||
    action.includes('refreshed') ||
    action === 'linked'
  ) {
    return 'ok'
  }
  return 'muted'
}

export function DataGatePage() {
  const { account } = useAuth()
  const canEdit = canManageCatalog(account)
  const admin = isAdmin(account)

  const [projects, setProjects] = useState<Project[]>([])
  const [projectId, setProjectId] = useState('')
  const [step, setStep] = useState<Step>('credentials')
  const [form, setForm] = useState(defaultCreds)
  const [secretSet, setSecretSet] = useState(false)
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null)
  const [lastSyncStatus, setLastSyncStatus] = useState<string | null>(null)
  const [lastSyncError, setLastSyncError] = useState<string | null>(null)
  const [lastSyncBatchId, setLastSyncBatchId] = useState<string | null>(null)
  const [preview, setPreview] = useState<DatagatePreview | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [syncNames, setSyncNames] = useState(true)
  const [refreshConfigs, setRefreshConfigs] = useState(true)
  const [importNew, setImportNew] = useState(false)
  const [deactivateRemoved, setDeactivateRemoved] = useState(false)
  const [deleteRemoved, setDeleteRemoved] = useState(false)
  const [result, setResult] = useState<DatagateImportResponse | null>(null)
  const [batchLogs, setBatchLogs] = useState<EntityChangeLog[]>([])
  const [busy, setBusy] = useState<BusyAction>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [errorDetail, setErrorDetail] = useState<string | null>(null)

  const busyLabel =
    busy === 'save'
      ? 'Saving credentials…'
      : busy === 'test'
        ? 'Testing DataGate connection…'
        : busy === 'preview'
          ? 'Loading servers and matching local services…'
          : busy === 'import'
            ? 'Importing selected servers (issuing CN / downloading configs)…'
            : busy === 'sync'
              ? 'Running scheduled sync (refresh configs / optional import & deactivate)…'
              : null

  useEffect(() => {
    void api.listProjects().then((r) => {
      setProjects(r.items)
      if (r.items[0] && !projectId) setProjectId(r.items[0].id)
    })
  }, [])

  useEffect(() => {
    if (!projectId) return
    setError(null)
    setErrorDetail(null)
    setMessage(null)
    setPreview(null)
    setResult(null)
    setDeactivateRemoved(false)
    setDeleteRemoved(false)
    setStep('credentials')
    void api
      .getDatagateIntegration(projectId)
      .then((integration) => {
        if (!integration) {
          setForm(defaultCreds)
          setSecretSet(false)
          return
        }
        applyIntegration(integration)
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Failed to load integration')
        setErrorDetail(err instanceof ApiError ? err.detail ?? null : null)
      })
  }, [projectId])

  const loadBatchLogs = async (pid: string, batchId?: string | null) => {
    try {
      const res = await api.listChangeLogs({
        project_id: pid,
        batch_id: batchId ?? undefined,
        limit: 20,
      })
      setBatchLogs(res.items)
    } catch {
      setBatchLogs([])
    }
  }

  const applyIntegration = (integration: DatagateIntegration) => {
    setForm({
      base_url: integration.base_url,
      client_id: integration.client_id,
      client_secret: '',
      monitor_cn_prefix: integration.monitor_cn_prefix,
      is_enabled: integration.is_enabled,
      auto_sync_enabled: integration.auto_sync_enabled ?? false,
      auto_sync_interval_hours: integration.auto_sync_interval_hours ?? 24,
      auto_sync_import_new: integration.auto_sync_import_new ?? false,
      auto_sync_deactivate_removed: integration.auto_sync_deactivate_removed ?? false,
    })
    setSecretSet(integration.client_secret_set)
    setLastSyncAt(integration.last_synced_at ?? null)
    setLastSyncStatus(integration.last_sync_status ?? null)
    setLastSyncError(integration.last_sync_error ?? null)
    setLastSyncBatchId(integration.last_sync_batch_id ?? null)
    void loadBatchLogs(integration.project_id, integration.last_sync_batch_id)
  }

  const allPreviewServerIds = useMemo(() => {
    if (!preview) return [] as number[]
    return [...preview.matched.map((m) => m.server.id), ...preview.new_servers.map((s) => s.id)]
  }, [preview])

  const removedLocal = preview?.removed_local ?? []

  const selectedMatched = useMemo(
    () => (preview ? preview.matched.filter((m) => selectedIds.has(m.server.id)).length : 0),
    [preview, selectedIds],
  )
  const selectedNew = useMemo(
    () => (preview ? preview.new_servers.filter((s) => selectedIds.has(s.id)).length : 0),
    [preview, selectedIds],
  )

  const canRunImport = selectedIds.size > 0 || deactivateRemoved || deleteRemoved

  const captureError = (err: unknown, fallback: string) => {
    if (err instanceof ApiError) {
      setError(err.message || fallback)
      setErrorDetail(err.detail ?? null)
      return
    }
    setError(fallback)
    setErrorDetail(null)
  }

  const onSave = async (event: FormEvent) => {
    event.preventDefault()
    if (!projectId || !canEdit) return
    setBusy('save')
    setError(null)
    setErrorDetail(null)
    setMessage(null)
    try {
      const saved = await api.upsertDatagateIntegration(projectId, {
        base_url: form.base_url,
        client_id: form.client_id,
        client_secret: form.client_secret || null,
        monitor_cn_prefix: form.monitor_cn_prefix,
        is_enabled: form.is_enabled,
        auto_sync_enabled: form.auto_sync_enabled,
        auto_sync_interval_hours: form.auto_sync_interval_hours,
        auto_sync_import_new: form.auto_sync_import_new,
        auto_sync_deactivate_removed: form.auto_sync_deactivate_removed,
      })
      applyIntegration(saved)
      setMessage('Credentials saved. You can test the connection or open Preview.')
      void loadBatchLogs(projectId, saved.last_sync_batch_id)
    } catch (err) {
      captureError(err, 'Save failed')
    } finally {
      setBusy(null)
    }
  }

  const onTest = async () => {
    if (!projectId || !canEdit) return
    setBusy('test')
    setError(null)
    setErrorDetail(null)
    setMessage(null)
    try {
      const res = await api.testDatagateConnection(projectId)
      setMessage(res.ok ? res.message : `Test failed: ${res.message}`)
    } catch (err) {
      captureError(err, 'Connection test failed')
    } finally {
      setBusy(null)
    }
  }

  const onSyncNow = async () => {
    if (!projectId || !canEdit) return
    setBusy('sync')
    setError(null)
    setErrorDetail(null)
    setMessage(null)
    try {
      const res = await api.runDatagateSync(projectId)
      setResult(res)
      setStep('result')
      if (res.batch_id) void loadBatchLogs(projectId, res.batch_id)
      const integration = await api.getDatagateIntegration(projectId)
      if (integration) applyIntegration(integration)
      const summary =
        `Sync finished: ${res.created} created, ${res.updated} updated, ${res.skipped} skipped` +
        `, ${res.deactivated ?? 0} deactivated, ${res.errors} errors` +
        (res.batch_id ? ` (batch ${res.batch_id})` : '') +
        '.'
      if (res.errors > 0) {
        setError(summary)
        setMessage(null)
      } else {
        setMessage(summary)
      }
    } catch (err) {
      captureError(err, 'Sync failed')
    } finally {
      setBusy(null)
    }
  }

  const onPreview = async () => {
    if (!projectId) return
    setBusy('preview')
    setError(null)
    setErrorDetail(null)
    setMessage(null)
    try {
      const res = await api.previewDatagateImport(projectId)
      setPreview(res)
      setSelectedIds(new Set([...res.matched.map((m) => m.server.id), ...res.new_servers.map((s) => s.id)]))
      setSyncNames(Boolean(res.matched.some((m) => m.name_differs)))
      setStep('preview')
      const removedCount = res.removed_local?.length ?? 0
      setMessage(
        `Preview ready: ${res.matched.length} matched, ${res.new_servers.length} new` +
          (removedCount ? `, ${removedCount} removed from DataGate` : '') +
          (res.unmatched_local.length ? `, ${res.unmatched_local.length} unmatched local` : '') +
          '.',
      )
    } catch (err) {
      captureError(err, 'Preview failed')
    } finally {
      setBusy(null)
    }
  }

  const toggleServer = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const onImport = async () => {
    if (!projectId || !canEdit) return
    setBusy('import')
    setError(null)
    setErrorDetail(null)
    setMessage(null)
    try {
      const res = await api.importDatagateServers(projectId, {
        sync_names: syncNames,
        refresh_configs: refreshConfigs,
        import_new: importNew,
        deactivate_removed: deactivateRemoved,
        delete_removed: deleteRemoved,
        server_ids: [...selectedIds],
      })
      setResult(res)
      setStep('result')
      if (res.batch_id) void loadBatchLogs(projectId, res.batch_id)
      const summary =
        `Import finished: ${res.created} created, ${res.updated} updated, ${res.skipped} skipped` +
        `, ${res.deactivated ?? 0} deactivated, ${res.deleted ?? 0} deleted, ${res.errors} errors` +
        (res.batch_id ? ` (batch ${res.batch_id})` : '') +
        '.'
      if (res.errors > 0) {
        setError(summary)
        setMessage(null)
      } else {
        setMessage(summary)
      }
    } catch (err) {
      captureError(err, 'Import failed')
      // Stay on preview so the user can retry without losing selection.
    } finally {
      setBusy(null)
    }
  }

  return (
    <AdminLayout
      title="DataGate"
      subtitle="Import VPN servers from DataGate Monitor into StatusGate services"
    >
      <nav className="datagate-steps" aria-label="Import steps">
        <span className={step === 'credentials' ? 'is-active' : ''}>1. Credentials</span>
        <span className={step === 'preview' ? 'is-active' : ''}>2. Preview</span>
        <span className={step === 'result' ? 'is-active' : ''}>3. Result</span>
      </nav>

      {busyLabel && (
        <div className="alert warning" role="status" aria-live="polite">
          {busyLabel}
        </div>
      )}
      {error && (
        <div className="alert error" role="alert">
          <div>{error}</div>
          {errorDetail && <pre className="datagate-error-detail">{errorDetail}</pre>}
        </div>
      )}
      {message && (
        <div className="alert success" role="status" aria-live="polite">
          {message}
        </div>
      )}

      <section className="panel">
        <h2>Project</h2>
        <label>
          Project
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            required
            disabled={busy !== null}
          >
            <option value="" disabled>
              Select project…
            </option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </section>

      {step === 'credentials' && (
        <section className="panel">
          <h2>1. Credentials</h2>
          <p className="muted">
            Register an Application in{' '}
            <a href="https://dash.datagateapp.com/" target="_blank" rel="noreferrer">
              DataGate Monitor
            </a>{' '}
            and paste clientId / clientSecret. API base is usually{' '}
            <code>https://api.datagateapp.com</code>.
          </p>
          <form className="stack-form" onSubmit={onSave}>
            <label>
              Base URL
              <input
                value={form.base_url}
                onChange={(e) => setForm({ ...form, base_url: e.target.value })}
                required
                disabled={!canEdit || busy !== null}
              />
            </label>
            <label>
              Client ID
              <input
                value={form.client_id}
                onChange={(e) => setForm({ ...form, client_id: e.target.value })}
                required
                disabled={!canEdit || busy !== null}
              />
            </label>
            <label>
              Client secret {secretSet ? '(leave blank to keep current)' : ''}
              <input
                type="password"
                value={form.client_secret}
                onChange={(e) => setForm({ ...form, client_secret: e.target.value })}
                required={!secretSet}
                disabled={!canEdit || busy !== null}
                autoComplete="off"
              />
            </label>
            <label>
              Monitor CN prefix
              <input
                value={form.monitor_cn_prefix}
                onChange={(e) => setForm({ ...form, monitor_cn_prefix: e.target.value })}
                required
                disabled={!canEdit || busy !== null}
              />
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={form.is_enabled}
                onChange={(e) => setForm({ ...form, is_enabled: e.target.checked })}
                disabled={!canEdit || busy !== null}
              />
              Enabled
            </label>
            <h3>Auto-sync (worker)</h3>
            <p className="muted">
              Safe defaults: update matched + refresh configs. Never auto-deletes. Optional: import new /
              deactivate removed. <strong>Run sync now</strong> uses the last saved flags (Save first if you
              changed them).
            </p>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={form.auto_sync_enabled}
                onChange={(e) => setForm({ ...form, auto_sync_enabled: e.target.checked })}
                disabled={!canEdit || busy !== null}
              />
              Enable automatic sync
            </label>
            <label>
              Interval (hours)
              <input
                type="number"
                min={1}
                max={168}
                value={form.auto_sync_interval_hours}
                onChange={(e) =>
                  setForm({ ...form, auto_sync_interval_hours: Number(e.target.value) || 24 })
                }
                disabled={!canEdit || busy !== null || !form.auto_sync_enabled}
              />
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={form.auto_sync_import_new}
                onChange={(e) => setForm({ ...form, auto_sync_import_new: e.target.checked })}
                disabled={!canEdit || busy !== null || !form.auto_sync_enabled}
              />
              Auto-import new servers
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={form.auto_sync_deactivate_removed}
                onChange={(e) => setForm({ ...form, auto_sync_deactivate_removed: e.target.checked })}
                disabled={!canEdit || busy !== null || !form.auto_sync_enabled}
              />
              Auto-deactivate removed DataGate servers
            </label>
            {secretSet && (
              <p className="muted">
                Last sync: {lastSyncAt ? new Date(lastSyncAt).toLocaleString() : 'never'}
                {lastSyncStatus ? ` · ${lastSyncStatus}` : ''}
                {lastSyncError ? ` · ${lastSyncError}` : ''}
                {lastSyncBatchId ? (
                  <>
                    {' '}
                    · batch <code>{lastSyncBatchId}</code>
                  </>
                ) : null}
              </p>
            )}
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              {canEdit && (
                <button type="submit" className="btn btn-primary" disabled={busy !== null || !projectId}>
                  {busy === 'save' ? 'Saving…' : 'Save'}
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void onTest()}
                  disabled={busy !== null || !projectId || !secretSet}
                >
                  {busy === 'test' ? 'Testing…' : 'Test connection'}
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void onSyncNow()}
                  disabled={busy !== null || !projectId || !secretSet}
                  title="Runs the same sync as the worker (saved auto-sync flags)"
                >
                  {busy === 'sync' ? 'Syncing…' : 'Run sync now'}
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void onPreview()}
                disabled={busy !== null || !projectId || !secretSet}
              >
                {busy === 'preview' ? 'Loading preview…' : 'Preview import'}
              </button>
            </div>
          </form>
        </section>
      )}

      {step === 'preview' && preview && (
        <section className="panel">
          <h2>2. Preview</h2>
          {preview.sync_names_question && <p>{preview.sync_names_question}</p>}
          <p className="muted">
            Selected: {selectedIds.size} ({selectedMatched} matched, {selectedNew} new)
            {removedLocal.length > 0 ? ` · removed from DataGate: ${removedLocal.length}` : ''}
          </p>

          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setStep('credentials')}
              disabled={busy !== null}
            >
              Back
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setSelectedIds(new Set(allPreviewServerIds))}
              disabled={busy !== null}
            >
              Select all
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setSelectedIds(new Set())}
              disabled={busy !== null}
            >
              Clear
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void onPreview()}
              disabled={busy !== null}
            >
              Refresh preview
            </button>
          </div>

          <h3>Matched — will update ({preview.matched.length})</h3>
          {preview.matched.length === 0 ? (
            <p className="muted">No existing StatusGate VPN services matched.</p>
          ) : (
            <p className="muted">
              These keep history: import updates name/config/link on the existing service, does not create a
              duplicate.
            </p>
          )}
          {preview.matched.length > 0 && (
            <table className="data-table">
              <thead>
                <tr>
                  <th />
                  <th>DataGate server</th>
                  <th>Local service</th>
                  <th>Type</th>
                  <th>Proto / host</th>
                  <th>Name diff</th>
                </tr>
              </thead>
              <tbody>
                {preview.matched.map((row) => (
                  <tr key={row.server.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(row.server.id)}
                        onChange={() => toggleServer(row.server.id)}
                        disabled={busy !== null}
                      />
                    </td>
                    <td>
                      {row.server.server_name} <span className="muted">#{row.server.id}</span>
                    </td>
                    <td>
                      {row.component.name} <span className="muted">({row.component.slug})</span>
                    </td>
                    <td>{row.server.check_type}</td>
                    <td>
                      {[row.proto, row.server.host, row.server.port].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td>{row.name_differs ? `→ ${row.suggested_name}` : 'same'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <h3>New servers — create only if checked below ({preview.new_servers.length})</h3>
          {preview.new_servers.length === 0 ? (
            <p className="muted">Nothing new to create.</p>
          ) : (
            <>
              <p className="muted">
                Only enable «Import new servers» if these are truly missing. Otherwise leave it off and fix
                matching / local services first — creating here starts a new service with empty history.
              </p>
              <table className="data-table">
                <thead>
                  <tr>
                    <th />
                    <th>Server</th>
                    <th>Type</th>
                    <th>Proto / host</th>
                    <th>Online</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.new_servers.map((server) => (
                    <tr key={server.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(server.id)}
                          onChange={() => toggleServer(server.id)}
                          disabled={busy !== null}
                        />
                      </td>
                      <td>
                        {server.server_name} <span className="muted">#{server.id}</span>
                      </td>
                      <td>{server.check_type}</td>
                      <td>
                        {[server.proto, server.host, server.port].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td>{server.is_online ? 'yes' : 'no'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {removedLocal.length > 0 && (
            <>
              <h3>Removed from DataGate — linked locally ({removedLocal.length})</h3>
              <p className="muted">
                These services still have a DataGate link, but the server is no longer in the enabled DG list.
                Enable deactivate (keeps history) or delete (admin only, irreversible) below.
                {(deactivateRemoved || deleteRemoved) && (
                  <> Will {deleteRemoved ? 'delete' : 'deactivate'} on import.</>
                )}
              </p>
              <ul className="muted">
                {removedLocal.map((c) => (
                  <li key={c.id}>
                    {c.name} <code>{c.slug}</code> ({c.check_type}
                    {c.datagate_server_id != null ? `, linked #${c.datagate_server_id}` : ''})
                  </li>
                ))}
              </ul>
            </>
          )}

          {preview.unmatched_local.length > 0 && (
            <>
              <h3>Unmatched local VPN services ({preview.unmatched_local.length})</h3>
              <p className="muted">
                Never linked or not selected in this batch — cleanup options do not apply here.
              </p>
              <ul className="muted">
                {preview.unmatched_local.map((c) => (
                  <li key={c.id}>
                    {c.name} <code>{c.slug}</code> ({c.check_type}
                    {c.datagate_server_id != null ? `, linked #${c.datagate_server_id}` : ''})
                  </li>
                ))}
              </ul>
            </>
          )}

          <div className="stack-form" style={{ marginTop: '1.25rem' }}>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={syncNames}
                onChange={(e) => setSyncNames(e.target.checked)}
                disabled={busy !== null}
              />
              Sync service and server names
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={refreshConfigs}
                onChange={(e) => setRefreshConfigs(e.target.checked)}
                disabled={busy !== null}
              />
              Refresh / issue OVPN and Xray configs (CN)
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={importNew}
                onChange={(e) => setImportNew(e.target.checked)}
                disabled={busy !== null}
              />
              Import new servers (creates services without history — only if they do not exist yet)
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={deactivateRemoved}
                onChange={(e) => {
                  const on = e.target.checked
                  setDeactivateRemoved(on)
                  if (on) setDeleteRemoved(false)
                }}
                disabled={busy !== null || removedLocal.length === 0}
              />
              Deactivate services removed from DataGate (history is kept)
            </label>
            {admin && (
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={deleteRemoved}
                  onChange={(e) => {
                    const on = e.target.checked
                    setDeleteRemoved(on)
                    if (on) setDeactivateRemoved(false)
                  }}
                  disabled={busy !== null || removedLocal.length === 0}
                />
                Delete services removed from DataGate (history cannot be restored)
              </label>
            )}
            {canEdit && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void onImport()}
                disabled={busy !== null || !canRunImport}
              >
                {busy === 'import'
                  ? 'Importing…'
                  : selectedIds.size > 0
                    ? `Import selected (${selectedIds.size})`
                    : 'Apply cleanup'}
              </button>
            )}
          </div>
        </section>
      )}

      {step === 'result' && result && (
        <section className="panel">
          <h2>3. Result</h2>
          <div className="datagate-result-summary">
            <span className="datagate-pill is-ok">created {result.created}</span>
            <span className="datagate-pill is-ok">updated {result.updated}</span>
            <span className="datagate-pill is-ok">deactivated {result.deactivated ?? 0}</span>
            <span className="datagate-pill is-warn">deleted {result.deleted ?? 0}</span>
            <span className="datagate-pill is-warn">skipped {result.skipped}</span>
            <span className={`datagate-pill ${result.errors ? 'is-error' : 'is-muted'}`}>
              errors {result.errors}
            </span>
          </div>
          <table className="data-table">
            <thead>
              <tr>
                <th>Server</th>
                <th>Status</th>
                <th>Message</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((item) => {
                const tone = actionTone(item.action)
                return (
                  <tr
                    key={`${item.server_id}-${item.action}-${item.component_id ?? ''}`}
                    className={`datagate-row-${tone}`}
                  >
                    <td>
                      {item.server_name} <span className="muted">#{item.server_id}</span>
                    </td>
                    <td>
                      <span className={`datagate-pill is-${tone}`}>{item.action}</span>
                    </td>
                    <td>{item.message ?? '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setStep('credentials')}>
              Back to credentials
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void onPreview()}
              disabled={busy !== null}
            >
              Preview again
            </button>
          </div>
          {batchLogs.length > 0 && (
            <>
              <h3 style={{ marginTop: '1.25rem' }}>Change log (batch)</h3>
              <ul className="muted">
                {batchLogs.map((log) => (
                  <li key={log.id}>
                    <code>{log.occurred_at}</code> · {log.entity_type}/{log.action}
                    {log.summary ? ` — ${log.summary}` : ''}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </AdminLayout>
  )
}
