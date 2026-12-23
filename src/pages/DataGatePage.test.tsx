import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DataGatePage } from './DataGatePage'

const listProjects = vi.fn()
const getDatagateIntegration = vi.fn()
const startDatagateSync = vi.fn()
const startDatagateImport = vi.fn()
const listChangeLogs = vi.fn()
const useAuth = vi.fn()

vi.mock('../api/client', () => ({
  ApiError: class ApiError extends Error {
    status: number
    constructor(message: string, status = 500) {
      super(message)
      this.status = status
    }
  },
  api: {
    listProjects: (...args: unknown[]) => listProjects(...args),
    getDatagateIntegration: (...args: unknown[]) => getDatagateIntegration(...args),
    upsertDatagateIntegration: vi.fn(),
    testDatagateConnection: vi.fn(),
    previewDatagateImport: vi.fn(),
    startDatagateImport: (...args: unknown[]) => startDatagateImport(...args),
    startDatagateSync: (...args: unknown[]) => startDatagateSync(...args),
    listChangeLogs: (...args: unknown[]) => listChangeLogs(...args),
  },
}))

vi.mock('../utils/datagateRun', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/datagateRun')>()),
  RUN_POLL_MS: 5,
}))

vi.mock('../auth/useAuth', () => ({
  useAuth: () => useAuth(),
}))

vi.mock('../components/AdminLayout', () => ({
  AdminLayout: ({ children, title }: { children: React.ReactNode; title: string }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}))

const integration = (over: Record<string, unknown> = {}) => ({
  project_id: 'proj-1',
  base_url: 'https://api.datagateapp.com',
  client_id: 'cid',
  client_secret_set: true,
  monitor_cn_prefix: 'statusgate',
  is_enabled: true,
  auto_sync_enabled: true,
  auto_sync_interval_hours: 24,
  auto_sync_import_new: false,
  auto_sync_deactivate_removed: true,
  last_synced_at: null,
  last_sync_started_at: null,
  last_sync_status: null,
  last_sync_error: null,
  last_sync_batch_id: null,
  ...over,
})

const batchLog = (diff: Record<string, number>, items: unknown[] = []) => ({
  items: [
    {
      id: 'log-1',
      occurred_at: '2026-12-24T10:00:00Z',
      source: 'api',
      entity_type: 'datagate_import_batch',
      entity_id: 'batch-1',
      action: 'sync',
      batch_id: 'batch-1',
      diff,
      after: { items },
    },
  ],
  total: 1,
  offset: 0,
  limit: 1,
})

const renderPage = () =>
  render(
    <MemoryRouter>
      <DataGatePage />
    </MemoryRouter>,
  )

const clickSyncNow = async () => {
  const syncBtn = await screen.findByRole('button', { name: 'Run sync now' })
  await waitFor(() => {
    expect(syncBtn).not.toBeDisabled()
  })
  await act(async () => {
    fireEvent.click(syncBtn)
  })
}

describe('DataGatePage background sync', () => {
  beforeEach(() => {
    listProjects.mockReset()
    getDatagateIntegration.mockReset()
    startDatagateSync.mockReset()
    startDatagateImport.mockReset()
    listChangeLogs.mockReset()
    useAuth.mockReturnValue({
      account: {
        id: '1',
        email: 'a@x.com',
        full_name: null,
        access_roles: ['admin'],
        is_totp_enabled: false,
        has_password: true,
        has_google: false,
      },
    })
    listProjects.mockResolvedValue({
      items: [{ id: 'proj-1', name: 'DataGate', slug: 'datagate', description: null, is_active: true }],
      total: 1,
    })
    listChangeLogs.mockResolvedValue({ items: [], total: 0 })
  })

  afterEach(() => cleanup())

  it('starts the sync, polls until it finishes and shows the result from the change log', async () => {
    startDatagateSync.mockResolvedValue({ batch_id: 'batch-1', status: 'running' })
    getDatagateIntegration
      .mockResolvedValueOnce(integration())
      .mockResolvedValueOnce(
        integration({
          last_sync_status: 'running',
          last_sync_started_at: new Date().toISOString(),
          last_sync_batch_id: 'batch-1',
        }),
      )
      .mockResolvedValue(
        integration({
          last_synced_at: '2026-12-24T10:00:00Z',
          last_sync_status: 'ok',
          last_sync_batch_id: 'batch-1',
        }),
      )
    listChangeLogs.mockImplementation((params: { entity_type?: string }) =>
      Promise.resolve(
        params.entity_type === 'datagate_import_batch'
          ? batchLog(
              { created: 2, updated: 0, skipped: 0, deactivated: 6, deleted: 0, errors: 0 },
              [{ server_id: 317, server_name: 'Madrid Xray', action: 'created' }],
            )
          : { items: [], total: 0 },
      ),
    )

    renderPage()
    await clickSyncNow()

    expect(startDatagateSync).toHaveBeenCalledWith('proj-1')
    expect(await screen.findByText(/Sync finished: 2 created, 0 updated/)).toBeInTheDocument()
    expect(screen.getByText(/deactivated 6/)).toBeInTheDocument()
    expect(screen.getByText('Madrid Xray')).toBeInTheDocument()
    expect(listChangeLogs).toHaveBeenCalledWith(
      expect.objectContaining({ batch_id: 'batch-1', entity_type: 'datagate_import_batch' }),
    )
  })

  it('shows the server-side error when the background run ends in error', async () => {
    startDatagateSync.mockResolvedValue({ batch_id: 'batch-1', status: 'running' })
    getDatagateIntegration
      .mockResolvedValueOnce(integration())
      .mockResolvedValue(
        integration({
          last_sync_status: 'error',
          last_sync_error: 'DataGate import failed: upstream down',
          last_sync_batch_id: 'batch-1',
        }),
      )

    renderPage()
    await clickSyncNow()

    expect(await screen.findByText('DataGate import failed: upstream down')).toBeInTheDocument()
  })

  it('shows the API error and does not poll when the run cannot start (409)', async () => {
    const { ApiError } = await import('../api/client')
    startDatagateSync.mockRejectedValue(new ApiError('A DataGate import/sync is already running for this project', 409))
    getDatagateIntegration.mockResolvedValue(integration())

    renderPage()
    await clickSyncNow()

    expect(await screen.findByText(/already running/)).toBeInTheDocument()
    expect(listChangeLogs).not.toHaveBeenCalledWith(expect.objectContaining({ batch_id: expect.any(String) }))
  })

  it('resumes following a run that is already in flight when the page opens', async () => {
    getDatagateIntegration
      .mockResolvedValueOnce(
        integration({
          last_sync_status: 'running',
          last_sync_started_at: new Date().toISOString(),
          last_sync_batch_id: 'batch-1',
        }),
      )
      .mockResolvedValue(
        integration({ last_synced_at: '2026-12-24T10:00:00Z', last_sync_status: 'ok', last_sync_batch_id: 'batch-1' }),
      )
    listChangeLogs.mockResolvedValue(batchLog({ created: 0, updated: 3, skipped: 0, deactivated: 0, deleted: 0, errors: 0 }))

    renderPage()

    expect(await screen.findByText(/Sync finished: 0 created, 3 updated/)).toBeInTheDocument()
    expect(startDatagateSync).not.toHaveBeenCalled()
  })

  it('ignores a stale running state instead of polling forever', async () => {
    getDatagateIntegration.mockResolvedValue(
      integration({
        last_sync_status: 'running',
        last_sync_started_at: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
        last_sync_batch_id: 'batch-old',
      }),
    )

    renderPage()

    const syncBtn = await screen.findByRole('button', { name: 'Run sync now' })
    await waitFor(() => {
      expect(syncBtn).not.toBeDisabled()
    })
    expect(screen.queryByText(/running on the server/)).not.toBeInTheDocument()
  })
})
