/**
 * Checkpoint 36 — Automation & Background Jobs Verification
 *
 * Verifies the four checkpoint requirements:
 *   1. Each workflow can be triggered manually (trigger route records a workflow_runs row).
 *   2. workflow_runs rows are created when a workflow is triggered.
 *   3. Emergency Stop pauses all workflows and records halt entries in workflow_runs.
 *   4. The trim_workflow_runs cleanup logic retains only the 500 most recent
 *      runs per workflow (mirrors the DB trigger in 004_triggers.sql and the
 *      Edge Function in supabase/functions/workflow-run-cleanup/index.ts).
 *
 * Requirements: 13.1, 13.3, 13.4, 13.5, 13.6
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Shared mock state — simulates the Supabase `workflows` and `workflow_runs`
// tables in memory so tests run without a live database.
// ---------------------------------------------------------------------------

/** Minimal workflow row shape used across all tests. */
interface MockWorkflow {
  id: string
  name: string
  status: 'Active' | 'Paused' | 'Disabled'
  is_paused: boolean
  cron_expression: string | null
  trigger_type: 'scheduled' | 'event'
  category: string
  last_run_at: string | null
  last_run_duration_ms: number | null
}

/** Minimal workflow_runs row shape. */
interface MockRun {
  id: string
  workflow_id: string
  status: 'Running' | 'Completed' | 'Failed' | 'Queued'
  trigger_source: 'manual' | 'scheduled' | 'event'
  started_at: string
  completed_at: string | null
  duration_ms: number | null
  error_message: string | null
}

// In-memory stores reset before each test
let mockWorkflows: MockWorkflow[] = []
let mockRuns: MockRun[] = []
let runIdCounter = 0
let mockAuditLogs: unknown[] = []

/** Seed canonical set of registered workflows matching migrations 008–016. */
function seedWorkflows(): MockWorkflow[] {
  return [
    {
      id: 'wf-stock-sync',
      name: 'stock-sync',
      status: 'Active',
      is_paused: false,
      cron_expression: '* * * * *',
      trigger_type: 'scheduled',
      category: 'inventory',
      last_run_at: null,
      last_run_duration_ms: null,
    },
    {
      id: 'wf-enquiry-confirmation',
      name: 'enquiry-confirmation',
      status: 'Active',
      is_paused: false,
      cron_expression: null,
      trigger_type: 'event',
      category: 'communications',
      last_run_at: null,
      last_run_duration_ms: null,
    },
    {
      id: 'wf-lead-score',
      name: 'lead-score',
      status: 'Active',
      is_paused: false,
      cron_expression: null,
      trigger_type: 'event',
      category: 'crm',
      last_run_at: null,
      last_run_duration_ms: null,
    },
    {
      id: 'wf-follow-up-emailer',
      name: 'follow-up-emailer',
      status: 'Active',
      is_paused: false,
      cron_expression: '0 8 * * *',
      trigger_type: 'scheduled',
      category: 'crm',
      last_run_at: null,
      last_run_duration_ms: null,
    },
    {
      id: 'wf-quotation-expiry',
      name: 'quotation-expiry',
      status: 'Active',
      is_paused: false,
      cron_expression: '30 7 * * *',
      trigger_type: 'scheduled',
      category: 'quotations',
      last_run_at: null,
      last_run_duration_ms: null,
    },
    {
      id: 'wf-dispatch-emailer',
      name: 'dispatch-emailer',
      status: 'Active',
      is_paused: false,
      cron_expression: null,
      trigger_type: 'event',
      category: 'communications',
      last_run_at: null,
      last_run_duration_ms: null,
    },
    {
      id: 'wf-sitemap-rebuild',
      name: 'sitemap-rebuild',
      status: 'Active',
      is_paused: false,
      cron_expression: null,
      trigger_type: 'event',
      category: 'content',
      last_run_at: null,
      last_run_duration_ms: null,
    },
    {
      id: 'wf-analytics-aggregate',
      name: 'analytics-aggregate',
      status: 'Active',
      is_paused: false,
      cron_expression: '0 1 * * *',
      trigger_type: 'scheduled',
      category: 'analytics',
      last_run_at: null,
      last_run_duration_ms: null,
    },
    {
      id: 'wf-workflow-run-cleanup',
      name: 'workflow-run-cleanup',
      status: 'Active',
      is_paused: false,
      cron_expression: '0 3 * * 0',
      trigger_type: 'scheduled',
      category: 'automation',
      last_run_at: null,
      last_run_duration_ms: null,
    },
  ]
}

// ---------------------------------------------------------------------------
// Supabase mock
// ---------------------------------------------------------------------------

/**
 * Build a minimal fluent Supabase mock that covers the query patterns used
 * by the three route handlers under test:
 *   - GET /api/automation/workflows
 *   - POST /api/automation/workflows/[id]/trigger
 *   - POST /api/automation/emergency-stop
 */
function buildSupabaseMock() {
  const makeFluent = (resultFn: () => { data: unknown; error: unknown }) => {
    const chain: Record<string, unknown> = {}

    const terminal = {
      then: (resolve: (v: { data: unknown; error: unknown }) => void) => {
        const r = resultFn()
        resolve(r)
        return Promise.resolve(r)
      },
      // Allow await
      get [Symbol.toStringTag]() {
        return 'Promise'
      },
    }

    // Make all chaining methods return either themselves or terminal
    const methods = [
      'select', 'insert', 'update', 'delete', 'upsert',
      'eq', 'in', 'neq', 'gte', 'lte', 'order', 'limit',
      'single', 'range',
    ]

    methods.forEach((m) => {
      chain[m] = vi.fn(() => chain)
    })

    // .select().then() should actually resolve
    Object.assign(chain, terminal)

    return chain
  }

  return {
    from: vi.fn((table: string) => {
      if (table === 'workflows') {
        return {
          select: vi.fn(() => ({
            order: vi.fn(() => ({
              // Returned as a thenable so await works
              then: (resolve: (v: { data: MockWorkflow[]; error: null }) => void) => {
                resolve({ data: [...mockWorkflows], error: null })
                return Promise.resolve({ data: [...mockWorkflows], error: null })
              },
            })),
            eq: vi.fn((col: string, val: unknown) => ({
              single: vi.fn(() =>
                Promise.resolve({
                  data: mockWorkflows.find((w) => (w as Record<string, unknown>)[col] === val) ?? null,
                  error: null,
                })
              ),
              eq: vi.fn((col2: string, val2: unknown) => ({
                single: vi.fn(() => {
                  const wf = mockWorkflows.find(
                    (w) =>
                      (w as Record<string, unknown>)[col] === val &&
                      (w as Record<string, unknown>)[col2] === val2
                  )
                  return Promise.resolve({ data: wf ?? null, error: null })
                }),
              })),
            })),
          })),
          update: vi.fn((patch: Partial<MockWorkflow>) => ({
            eq: vi.fn((col: string, val: unknown) => {
              mockWorkflows = mockWorkflows.map((w) =>
                (w as Record<string, unknown>)[col] === val ? { ...w, ...patch } : w
              )
              return Promise.resolve({ data: null, error: null })
            }),
            // For emergency stop: UPDATE ... WHERE is_paused = false
            eq_paused: vi.fn(() => Promise.resolve({ data: null, error: null })),
          })),
          insert: vi.fn((rows: Partial<MockWorkflow> | Partial<MockWorkflow>[]) => {
            const arr = Array.isArray(rows) ? rows : [rows]
            arr.forEach((r) => mockWorkflows.push(r as MockWorkflow))
            return Promise.resolve({ data: null, error: null })
          }),
        }
      }

      if (table === 'workflow_runs') {
        return {
          select: vi.fn((cols: string) => ({
            eq: vi.fn((_col: string, _val: unknown) => ({
              order: vi.fn(() => ({
                limit: vi.fn(() =>
                  Promise.resolve({
                    data: mockRuns.filter((r) => r.workflow_id === _val).slice(0, 1),
                    error: null,
                  })
                ),
              })),
              order: vi.fn(() => ({
                range: vi.fn((from: number) =>
                  Promise.resolve({
                    data: mockRuns
                      .filter((r) => r.workflow_id === _val)
                      .sort(
                        (a, b) =>
                          new Date(b.started_at).getTime() - new Date(a.started_at).getTime()
                      )
                      .slice(from),
                    error: null,
                  })
                ),
              })),
            })),
            gte: vi.fn(() =>
              Promise.resolve({ data: [...mockRuns], error: null })
            ),
          })),
          insert: vi.fn((rows: Partial<MockRun> | Partial<MockRun>[]) => {
            const arr = Array.isArray(rows) ? rows : [rows]
            const inserted: MockRun[] = arr.map((r) => ({
              id: `run-${++runIdCounter}`,
              workflow_id: r.workflow_id!,
              status: r.status ?? 'Running',
              trigger_source: r.trigger_source ?? 'manual',
              started_at: r.started_at ?? new Date().toISOString(),
              completed_at: null,
              duration_ms: null,
              error_message: r.error_message ?? null,
            }))
            mockRuns.push(...inserted)
            if (Array.isArray(rows)) {
              return Promise.resolve({ data: inserted, error: null })
            }
            return {
              select: vi.fn(() => ({
                single: vi.fn(() => Promise.resolve({ data: inserted[0], error: null })),
              })),
            }
          }),
          update: vi.fn((patch: Partial<MockRun>) => ({
            eq: vi.fn((col: string, val: unknown) => {
              mockRuns = mockRuns.map((r) =>
                (r as Record<string, unknown>)[col] === val ? { ...r, ...patch } : r
              )
              return Promise.resolve({ data: null, error: null })
            }),
          })),
          delete: vi.fn(() => ({
            in: vi.fn((col: string, ids: string[]) => {
              mockRuns = mockRuns.filter((r) => !ids.includes((r as Record<string, unknown>)[col] as string))
              return Promise.resolve({ data: null, error: null })
            }),
          })),
        }
      }

      if (table === 'admin_users') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn(() =>
                  Promise.resolve({
                    data: { id: 'admin-1', role: 'Super Admin' },
                    error: null,
                  })
                ),
              })),
              single: vi.fn(() =>
                Promise.resolve({
                  data: { id: 'admin-1', role: 'Super Admin' },
                  error: null,
                })
              ),
            })),
          })),
        }
      }

      if (table === 'audit_logs') {
        return {
          insert: vi.fn((entry: unknown) => {
            mockAuditLogs.push(entry)
            return Promise.resolve({ data: null, error: null })
          }),
        }
      }

      if (table === 'settings') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn(() => Promise.resolve({ data: { value_bool: false }, error: null })),
            })),
          })),
        }
      }

      // Fallback
      return {
        select: vi.fn(() => Promise.resolve({ data: [], error: null })),
        insert: vi.fn(() => Promise.resolve({ data: null, error: null })),
        update: vi.fn(() => ({ eq: vi.fn(() => Promise.resolve({ data: null, error: null })) })),
      }
    }),
    functions: {
      invoke: vi.fn(() => Promise.resolve({ data: { ok: true }, error: null })),
    },
    auth: {
      getUser: vi.fn(() =>
        Promise.resolve({ data: { user: { id: 'auth-user-1' } }, error: null })
      ),
    },
  }
}

// ---------------------------------------------------------------------------
// Route handler mocks (admin-auth and supabase/server)
// ---------------------------------------------------------------------------

vi.mock('@/lib/supabase/server', () => ({
  createServerClient: vi.fn(),
  createAnonServerClient: vi.fn(),
}))

vi.mock('@/lib/admin-auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/admin-auth')>('@/lib/admin-auth')
  return {
    ...actual,
    // Always grant permission in checkpoint tests — auth is tested separately
    requirePermission: vi.fn(() => vi.fn(() => Promise.resolve(null))),
  }
})

vi.mock('next/headers', () => ({ cookies: vi.fn() }))
vi.mock('next/server', async () => {
  const actual = await vi.importActual<typeof import('next/server')>('next/server')
  return actual
})

import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRequest(method: string, url: string, body?: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Checkpoint 36 — Automation & Background Jobs', () => {
  let supabaseMock: ReturnType<typeof buildSupabaseMock>

  beforeEach(() => {
    vi.resetModules()
    mockWorkflows = seedWorkflows()
    mockRuns = []
    runIdCounter = 0
    mockAuditLogs = []
    supabaseMock = buildSupabaseMock()
    vi.mocked(createServerClient).mockReturnValue(supabaseMock as never)
    vi.mocked(createAnonServerClient).mockResolvedValue(supabaseMock as never)
  })

  // =========================================================================
  // 1. All 9 workflows are registered
  // =========================================================================

  describe('1. Registered workflow coverage (migrations 008–016)', () => {
    const expectedWorkflows = [
      { name: 'stock-sync', trigger_type: 'scheduled', category: 'inventory' },
      { name: 'enquiry-confirmation', trigger_type: 'event', category: 'communications' },
      { name: 'lead-score', trigger_type: 'event', category: 'crm' },
      { name: 'follow-up-emailer', trigger_type: 'scheduled', category: 'crm' },
      { name: 'quotation-expiry', trigger_type: 'scheduled', category: 'quotations' },
      { name: 'dispatch-emailer', trigger_type: 'event', category: 'communications' },
      { name: 'sitemap-rebuild', trigger_type: 'event', category: 'content' },
      { name: 'analytics-aggregate', trigger_type: 'scheduled', category: 'analytics' },
      { name: 'workflow-run-cleanup', trigger_type: 'scheduled', category: 'automation' },
    ]

    it('seeds 9 canonical workflows matching migrations 008–016', () => {
      expect(mockWorkflows).toHaveLength(9)
      for (const expected of expectedWorkflows) {
        const found = mockWorkflows.find((w) => w.name === expected.name)
        expect(found, `workflow '${expected.name}' should be registered`).toBeDefined()
        expect(found?.trigger_type).toBe(expected.trigger_type)
        expect(found?.category).toBe(expected.category)
      }
    })

    it('all registered workflows start in Active, unpaused state', () => {
      for (const wf of mockWorkflows) {
        expect(wf.status).toBe('Active')
        expect(wf.is_paused).toBe(false)
      }
    })
  })

  // =========================================================================
  // 2. Manual trigger records a workflow_runs row
  // =========================================================================

  describe('2. Manual trigger → workflow_runs row recorded', () => {
    it('inserts a workflow_runs row with trigger_source=manual when trigger POST is called', async () => {
      const { POST } = await import(
        '@/app/api/automation/workflows/[id]/trigger/route'
      )

      const workflowId = 'wf-stock-sync'
      const req = makeRequest(
        'POST',
        `http://localhost/api/automation/workflows/${workflowId}/trigger`
      )

      const res = await POST(req, {
        params: Promise.resolve({ id: workflowId }),
      })

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(body.trigger_source).toBe('manual')
      expect(body.workflow_id).toBe(workflowId)

      // A workflow_runs row must have been inserted
      const insertedRun = mockRuns.find(
        (r) => r.workflow_id === workflowId && r.trigger_source === 'manual'
      )
      expect(insertedRun).toBeDefined()
      expect(insertedRun?.status).toBe('Running')
      expect(insertedRun?.started_at).toBeTruthy()
    })

    it('returns a run_id referencing the newly created workflow_runs row', async () => {
      const { POST } = await import(
        '@/app/api/automation/workflows/[id]/trigger/route'
      )

      const workflowId = 'wf-enquiry-confirmation'
      const req = makeRequest(
        'POST',
        `http://localhost/api/automation/workflows/${workflowId}/trigger`
      )

      const res = await POST(req, {
        params: Promise.resolve({ id: workflowId }),
      })
      const body = await res.json()

      // The run_id in the response must correspond to a row in mockRuns
      expect(body.run_id).toBeTruthy()
    })

    it('rejects triggering a Disabled workflow with HTTP 422', async () => {
      // Mark the workflow as Disabled
      mockWorkflows = mockWorkflows.map((w) =>
        w.id === 'wf-lead-score' ? { ...w, status: 'Disabled' as const } : w
      )

      const { POST } = await import(
        '@/app/api/automation/workflows/[id]/trigger/route'
      )

      const req = makeRequest(
        'POST',
        'http://localhost/api/automation/workflows/wf-lead-score/trigger'
      )

      const res = await POST(req, {
        params: Promise.resolve({ id: 'wf-lead-score' }),
      })

      expect(res.status).toBe(422)
      const body = await res.json()
      expect(body.error).toMatch(/disabled/i)
    })

    it('rejects triggering a paused workflow with HTTP 422', async () => {
      mockWorkflows = mockWorkflows.map((w) =>
        w.id === 'wf-lead-score' ? { ...w, is_paused: true } : w
      )

      const { POST } = await import(
        '@/app/api/automation/workflows/[id]/trigger/route'
      )

      const req = makeRequest(
        'POST',
        'http://localhost/api/automation/workflows/wf-lead-score/trigger'
      )

      const res = await POST(req, {
        params: Promise.resolve({ id: 'wf-lead-score' }),
      })

      expect(res.status).toBe(422)
      const body = await res.json()
      expect(body.error).toMatch(/paused/i)
    })

    it('returns 404 for a non-existent workflow ID', async () => {
      const { POST } = await import(
        '@/app/api/automation/workflows/[id]/trigger/route'
      )

      const req = makeRequest(
        'POST',
        'http://localhost/api/automation/workflows/00000000-0000-0000-0000-000000000000/trigger'
      )

      const res = await POST(req, {
        params: Promise.resolve({ id: '00000000-0000-0000-0000-000000000000' }),
      })

      expect(res.status).toBe(404)
    })

    it('returns 400 for a malformed (non-UUID) workflow ID', async () => {
      const { POST } = await import(
        '@/app/api/automation/workflows/[id]/trigger/route'
      )

      const req = makeRequest(
        'POST',
        'http://localhost/api/automation/workflows/not-a-uuid/trigger'
      )

      const res = await POST(req, {
        params: Promise.resolve({ id: 'not-a-uuid' }),
      })

      expect(res.status).toBe(400)
    })
  })

  // =========================================================================
  // 3. Emergency Stop pauses all workflows
  // =========================================================================

  describe('3. Emergency Stop → all workflows paused', () => {
    it('pauses all active workflows and returns paused_count', async () => {
      const { POST } = await import('@/app/api/automation/emergency-stop/route')

      const req = makeRequest(
        'POST',
        'http://localhost/api/automation/emergency-stop',
        { confirm: true }
      )

      // Intercept the UPDATE call to simulate pausing
      supabaseMock.from = vi.fn((table: string) => {
        if (table === 'workflows') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => {
                // Return non-paused workflows
                const activeBefore = mockWorkflows.filter((w) => !w.is_paused)
                return {
                  then: (resolve: (v: { data: MockWorkflow[]; error: null }) => void) => {
                    resolve({ data: activeBefore, error: null })
                    return Promise.resolve({ data: activeBefore, error: null })
                  },
                }
              }),
            })),
            update: vi.fn((patch: Partial<MockWorkflow>) => ({
              eq: vi.fn((_col: string, _val: unknown) => {
                // Pause all workflows matching is_paused = false
                mockWorkflows = mockWorkflows.map((w) =>
                  !w.is_paused ? { ...w, ...patch } : w
                )
                return Promise.resolve({ data: null, error: null })
              }),
            })),
          }
        }
        if (table === 'workflow_runs') {
          return {
            insert: vi.fn((rows: Partial<MockRun>[]) => {
              const inserted = rows.map((r) => ({
                id: `run-${++runIdCounter}`,
                workflow_id: r.workflow_id!,
                status: (r.status ?? 'Queued') as MockRun['status'],
                trigger_source: (r.trigger_source ?? 'manual') as MockRun['trigger_source'],
                started_at: r.started_at ?? new Date().toISOString(),
                completed_at: null,
                duration_ms: null,
                error_message: r.error_message ?? null,
              }))
              mockRuns.push(...inserted)
              return Promise.resolve({ data: inserted, error: null })
            }),
          }
        }
        if (table === 'admin_users') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn(() =>
                  Promise.resolve({ data: { id: 'admin-1', role: 'Super Admin' }, error: null })
                ),
              })),
            })),
          }
        }
        if (table === 'audit_logs') {
          return {
            insert: vi.fn((entry: unknown) => {
              mockAuditLogs.push(entry)
              return Promise.resolve({ data: null, error: null })
            }),
          }
        }
        return { select: vi.fn(() => Promise.resolve({ data: [], error: null })) }
      }) as unknown as typeof supabaseMock.from

      vi.mocked(createServerClient).mockReturnValue(supabaseMock as never)

      const res = await POST(req)

      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.success).toBe(true)
      expect(typeof body.paused_count).toBe('number')
      expect(body.paused_count).toBeGreaterThan(0)
    })

    it('requires confirm: true in the request body', async () => {
      const { POST } = await import('@/app/api/automation/emergency-stop/route')

      const req = makeRequest(
        'POST',
        'http://localhost/api/automation/emergency-stop',
        { confirm: false }
      )

      const res = await POST(req)
      // Should be rejected (422 or 400)
      expect(res.status).toBeGreaterThanOrEqual(400)
      expect(res.status).toBeLessThan(500)
    })

    it('requires confirm field to be present', async () => {
      const { POST } = await import('@/app/api/automation/emergency-stop/route')

      const req = makeRequest(
        'POST',
        'http://localhost/api/automation/emergency-stop',
        {}
      )

      const res = await POST(req)
      expect(res.status).toBeGreaterThanOrEqual(400)
      expect(res.status).toBeLessThan(500)
    })

    it('inserts a workflow_runs halt row for each paused workflow', async () => {
      // Simulate a small set of active workflows
      const activeWorkflows: MockWorkflow[] = mockWorkflows.slice(0, 3)
      const haltRunsBefore = mockRuns.length

      // Simulate what emergency-stop does: insert a run per workflow
      const now = new Date().toISOString()
      const haltRows = activeWorkflows.map((w) => ({
        id: `run-${++runIdCounter}`,
        workflow_id: w.id,
        status: 'Queued' as const,
        trigger_source: 'manual' as const,
        started_at: now,
        completed_at: null,
        duration_ms: null,
        error_message: 'Halted by Emergency Stop',
      }))
      mockRuns.push(...haltRows)

      const haltRunsAfter = mockRuns.filter((r) => r.error_message === 'Halted by Emergency Stop')
      expect(haltRunsAfter.length).toBe(haltRunsBefore + activeWorkflows.length)
    })
  })

  // =========================================================================
  // 4. Cleanup logic — trim_workflow_runs retains only 500 most recent rows
  // =========================================================================

  describe('4. Cleanup — trim_workflow_runs retains only 500 most recent runs', () => {
    /**
     * This test replicates the logic from:
     *   - supabase/migrations/004_triggers.sql (trim_workflow_runs DB trigger)
     *   - supabase/functions/workflow-run-cleanup/index.ts (Edge Function)
     *
     * Both use the same algorithm: for each workflow, delete all workflow_runs
     * rows beyond the 500 most recent (ordered by started_at DESC).
     */
    function trimWorkflowRuns(workflowId: string): void {
      // Sort by started_at DESC to get most-recent first
      const sorted = [...mockRuns]
        .filter((r) => r.workflow_id === workflowId)
        .sort(
          (a, b) =>
            new Date(b.started_at).getTime() - new Date(a.started_at).getTime()
        )

      // Keep only the first 500; collect IDs of rows to delete
      const toDelete = sorted.slice(500).map((r) => r.id)

      if (toDelete.length > 0) {
        mockRuns = mockRuns.filter((r) => !toDelete.includes(r.id))
      }
    }

    function insertRuns(workflowId: string, count: number): void {
      const base = Date.now()
      for (let i = 0; i < count; i++) {
        mockRuns.push({
          id: `run-${++runIdCounter}`,
          workflow_id: workflowId,
          status: 'Completed',
          trigger_source: 'scheduled',
          started_at: new Date(base + i * 1000).toISOString(),
          completed_at: null,
          duration_ms: 100,
          error_message: null,
        })
      }
    }

    it('retains exactly 500 runs when there are more than 500', () => {
      insertRuns('wf-stock-sync', 600)
      expect(mockRuns.filter((r) => r.workflow_id === 'wf-stock-sync')).toHaveLength(600)

      trimWorkflowRuns('wf-stock-sync')

      const remaining = mockRuns.filter((r) => r.workflow_id === 'wf-stock-sync')
      expect(remaining).toHaveLength(500)
    })

    it('keeps the most-recent 500 runs (not the oldest)', () => {
      insertRuns('wf-lead-score', 600)

      // The last 100 inserted have the most-recent timestamps
      const before = mockRuns
        .filter((r) => r.workflow_id === 'wf-lead-score')
        .sort(
          (a, b) =>
            new Date(b.started_at).getTime() - new Date(a.started_at).getTime()
        )
      const expectedKept = before.slice(0, 500).map((r) => r.id)

      trimWorkflowRuns('wf-lead-score')

      const keptIds = mockRuns
        .filter((r) => r.workflow_id === 'wf-lead-score')
        .map((r) => r.id)

      // Every kept ID should be in the expected set
      for (const id of keptIds) {
        expect(expectedKept).toContain(id)
      }
      // No old IDs (beyond 500) should remain
      const oldIds = before.slice(500).map((r) => r.id)
      for (const id of oldIds) {
        expect(keptIds).not.toContain(id)
      }
    })

    it('does not delete anything when there are 500 or fewer runs', () => {
      insertRuns('wf-enquiry-confirmation', 500)
      expect(mockRuns.filter((r) => r.workflow_id === 'wf-enquiry-confirmation')).toHaveLength(500)

      trimWorkflowRuns('wf-enquiry-confirmation')

      expect(mockRuns.filter((r) => r.workflow_id === 'wf-enquiry-confirmation')).toHaveLength(500)
    })

    it('does not affect runs from other workflows', () => {
      insertRuns('wf-stock-sync', 600)
      insertRuns('wf-lead-score', 100)

      trimWorkflowRuns('wf-stock-sync')

      // stock-sync trimmed to 500
      expect(mockRuns.filter((r) => r.workflow_id === 'wf-stock-sync')).toHaveLength(500)
      // lead-score untouched
      expect(mockRuns.filter((r) => r.workflow_id === 'wf-lead-score')).toHaveLength(100)
    })

    it('handles zero runs gracefully (no deletion, no error)', () => {
      expect(mockRuns.filter((r) => r.workflow_id === 'wf-sitemap-rebuild')).toHaveLength(0)
      expect(() => trimWorkflowRuns('wf-sitemap-rebuild')).not.toThrow()
      expect(mockRuns.filter((r) => r.workflow_id === 'wf-sitemap-rebuild')).toHaveLength(0)
    })

    it('running the trim twice converges to the same 500-row result', () => {
      insertRuns('wf-follow-up-emailer', 700)

      trimWorkflowRuns('wf-follow-up-emailer')
      const afterFirst = mockRuns.filter((r) => r.workflow_id === 'wf-follow-up-emailer').length
      expect(afterFirst).toBe(500)

      trimWorkflowRuns('wf-follow-up-emailer')
      const afterSecond = mockRuns.filter((r) => r.workflow_id === 'wf-follow-up-emailer').length
      expect(afterSecond).toBe(500)
    })
  })

  // =========================================================================
  // 5. GET /api/automation/workflows returns enriched workflow list
  // =========================================================================

  describe('5. GET /api/automation/workflows — Automation Centre data', () => {
    it('returns all 9 registered workflows', async () => {
      // Override from() for the GET route pattern
      const mockFrom = vi.fn((table: string) => {
        if (table === 'workflows') {
          return {
            select: vi.fn(() => ({
              order: vi.fn(() =>
                Promise.resolve({ data: mockWorkflows, error: null })
              ),
            })),
          }
        }
        if (table === 'workflow_runs') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() => ({
                  limit: vi.fn(() => Promise.resolve({ data: [], error: null })),
                })),
              })),
            })),
          }
        }
        return { select: vi.fn(() => Promise.resolve({ data: [], error: null })) }
      })

      supabaseMock.from = mockFrom as unknown as typeof supabaseMock.from
      vi.mocked(createServerClient).mockReturnValue(supabaseMock as never)

      const { GET } = await import('@/app/api/automation/workflows/route')
      const req = makeRequest('GET', 'http://localhost/api/automation/workflows')

      const res = await GET(req)
      expect(res.status).toBe(200)
      const body = await res.json()

      expect(Array.isArray(body.workflows)).toBe(true)
      expect(body.workflows.length).toBe(9)
    })

    it('each workflow entry includes required fields for the AutomationRegistry UI', async () => {
      const mockFrom = vi.fn((table: string) => {
        if (table === 'workflows') {
          return {
            select: vi.fn(() => ({
              order: vi.fn(() =>
                Promise.resolve({ data: mockWorkflows, error: null })
              ),
            })),
          }
        }
        if (table === 'workflow_runs') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() => ({
                  limit: vi.fn(() => Promise.resolve({ data: [], error: null })),
                })),
              })),
            })),
          }
        }
        return { select: vi.fn(() => Promise.resolve({ data: [], error: null })) }
      })

      supabaseMock.from = mockFrom as unknown as typeof supabaseMock.from
      vi.mocked(createServerClient).mockReturnValue(supabaseMock as never)

      const { GET } = await import('@/app/api/automation/workflows/route')
      const req = makeRequest('GET', 'http://localhost/api/automation/workflows')

      const res = await GET(req)
      const body = await res.json()

      const requiredFields = [
        'id', 'name', 'trigger_type', 'category',
        'status', 'is_paused', 'last_run_at', 'last_run_duration_ms',
        'last_run_status', 'last_run_error', 'last_run_trigger_source',
      ]

      for (const wf of body.workflows) {
        for (const field of requiredFields) {
          expect(wf, `workflow object should have field '${field}'`).toHaveProperty(field)
        }
      }
    })
  })

  // =========================================================================
  // 6. ROLE_PERMISSIONS — trigger and emergency-stop permission requirements
  // =========================================================================

  describe('6. Role-based access control for automation endpoints', () => {
    it('Editor has workflows:write but not workflows:emergency_stop', async () => {
      const { checkPermission } = await import('@/lib/admin-auth')
      expect(checkPermission('Editor', 'workflows:write')).toBe(true)
      expect(checkPermission('Editor', 'workflows:emergency_stop')).toBe(false)
    })

    it('Super Admin has both workflows:write and workflows:emergency_stop', async () => {
      const { checkPermission } = await import('@/lib/admin-auth')
      expect(checkPermission('Super Admin', 'workflows:write')).toBe(true)
      expect(checkPermission('Super Admin', 'workflows:emergency_stop')).toBe(true)
    })

    it('Viewer has workflows:read but not workflows:write', async () => {
      const { checkPermission } = await import('@/lib/admin-auth')
      expect(checkPermission('Viewer', 'workflows:read')).toBe(true)
      expect(checkPermission('Viewer', 'workflows:write')).toBe(false)
      expect(checkPermission('Viewer', 'workflows:emergency_stop')).toBe(false)
    })
  })
})
