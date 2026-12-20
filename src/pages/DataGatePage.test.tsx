import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DataGatePage } from './DataGatePage'

const listProjects = vi.fn()
const getDatagateIntegration = vi.fn()
const runDatagateSync = vi.fn()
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
    importDatagateServers: vi.fn(),
    runDatagateSync: (...args: unknown[]) => runDatagateSync(...args),
    listChangeLogs: (...args: unknown[]) => listChangeLogs(...args),
  },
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

describe('DataGatePage Run sync now', () => {
  beforeEach(() => {
    listProjects.mockReset()
    getDatagateIntegration.mockReset()
    runDatagateSync.mockReset()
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
    getDatagateIntegration.mockResolvedValue({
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
      last_sync_status: null,
      last_sync_error: null,
      last_sync_batch_id: null,
    })
    listChangeLogs.mockResolvedValue({ items: [], total: 0 })
  })

  afterEach(() => cleanup())

  it('runs scheduled sync and shows result summary', async () => {
    runDatagateSync.mockResolvedValue({
      items: [],
      created: 0,
      updated: 2,
      skipped: 0,
      errors: 0,
      deactivated: 1,
      deleted: 0,
      batch_id: 'batch-1',
    })
    getDatagateIntegration
      .mockResolvedValueOnce({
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
        last_sync_status: null,
        last_sync_error: null,
        last_sync_batch_id: null,
      })
      .mockResolvedValueOnce({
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
        last_synced_at: '2026-09-07T12:00:00Z',
        last_sync_status: 'ok',
        last_sync_error: null,
        last_sync_batch_id: 'batch-1',
      })

    render(
      <MemoryRouter>
        <DataGatePage />
      </MemoryRouter>,
    )

    const syncBtn = await screen.findByRole('button', { name: 'Run sync now' })
    await waitFor(() => {
      expect(syncBtn).not.toBeDisabled()
    })
    await act(async () => {
      fireEvent.click(syncBtn)
    })

    await waitFor(() => {
      expect(runDatagateSync).toHaveBeenCalledWith('proj-1')
    })
    expect(await screen.findByText(/Sync finished: 0 created, 2 updated/)).toBeInTheDocument()
    expect(screen.getByText(/updated 2/)).toBeInTheDocument()
    expect(listChangeLogs).toHaveBeenCalledWith(
      expect.objectContaining({ project_id: 'proj-1', batch_id: 'batch-1' }),
    )
  })

  it('shows sync failure message when API errors', async () => {
    const { ApiError } = await import('../api/client')
    runDatagateSync.mockRejectedValue(new ApiError('upstream down', 502))

    render(
      <MemoryRouter>
        <DataGatePage />
      </MemoryRouter>,
    )

    const syncBtn = await screen.findByRole('button', { name: 'Run sync now' })
    await waitFor(() => {
      expect(syncBtn).not.toBeDisabled()
    })
    await act(async () => {
      fireEvent.click(syncBtn)
    })

    expect(await screen.findByText('upstream down')).toBeInTheDocument()
    expect(runDatagateSync).toHaveBeenCalledWith('proj-1')
    expect(listChangeLogs).not.toHaveBeenCalledWith(
      expect.objectContaining({ batch_id: expect.any(String) }),
    )
  })
})
