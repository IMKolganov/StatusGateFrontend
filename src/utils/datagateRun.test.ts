import { describe, expect, it } from 'vitest'
import type { EntityChangeLog } from '../api/client'
import { importResultFromChangeLogs, summarizeRun } from './datagateRun'

const log = (over: Partial<EntityChangeLog>): EntityChangeLog => ({
  id: 'l1',
  occurred_at: '2026-12-24T10:00:00Z',
  source: 'api',
  entity_type: 'monitored_component',
  entity_id: 'c1',
  action: 'update',
  ...over,
})

describe('importResultFromChangeLogs', () => {
  it('builds the result from the batch entry, ignoring per-component entries', () => {
    const result = importResultFromChangeLogs(
      [
        log({ entity_type: 'monitored_component' }),
        log({
          entity_type: 'datagate_import_batch',
          diff: { created: 2, updated: 14, skipped: 1, deactivated: 6, deleted: 0, errors: 1, removed_detected: 183 },
          after: {
            items: [{ server_id: 317, server_name: 'Madrid Xray', action: 'created', component_id: 'c9' }],
          },
        }),
      ],
      'b-1',
    )
    expect(result).toEqual({
      items: [{ server_id: 317, server_name: 'Madrid Xray', action: 'created', component_id: 'c9' }],
      created: 2,
      updated: 14,
      skipped: 1,
      errors: 1,
      deactivated: 6,
      deleted: 0,
      batch_id: 'b-1',
    })
  })

  it('returns null without a batch entry and tolerates missing fields', () => {
    expect(importResultFromChangeLogs([log({})], 'b-1')).toBeNull()
    const sparse = importResultFromChangeLogs([log({ entity_type: 'datagate_import_batch' })], 'b-2')
    expect(sparse).toMatchObject({ items: [], created: 0, errors: 0, batch_id: 'b-2' })
  })
})

describe('summarizeRun', () => {
  const result = { items: [], created: 2, updated: 1, skipped: 0, errors: 0, deactivated: 6, deleted: 0, batch_id: 'b-1' }
  it('mentions deleted only for imports', () => {
    expect(summarizeRun('sync', result)).toBe(
      'Sync finished: 2 created, 1 updated, 0 skipped, 6 deactivated, 0 errors (batch b-1).',
    )
    expect(summarizeRun('import', result)).toContain('6 deactivated, 0 deleted, 0 errors')
  })
})
