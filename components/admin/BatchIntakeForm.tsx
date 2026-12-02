'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface DeviceLine {
  model: string
  storage_capacity: string
  series: string
  grade: 'A' | 'B' | 'C' | 'Refurbished'
  quantity: number
  price_ngn: number
}

function emptyLine(): DeviceLine {
  return {
    model: '',
    storage_capacity: '',
    series: '',
    grade: 'A',
    quantity: 1,
    price_ngn: 0,
  }
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10)
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * BatchIntakeForm
 *
 * Collects batch details and one or more device lines, then POSTs to
 * /api/inventory/batches. Renders a success state after a successful
 * submission and resets after 1500 ms.
 *
 * Requirements: 1.2
 */
export default function BatchIntakeForm() {
  // --- Batch header fields ---
  const [reference, setReference] = useState('')
  const [intakeDate, setIntakeDate] = useState(todayISO())
  const [supplier, setSupplier] = useState('')
  const [notes, setNotes] = useState('')

  // --- Device lines ---
  const [deviceLines, setDeviceLines] = useState<DeviceLine[]>([emptyLine()])

  // --- UI state ---
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [success, setSuccess] = useState(false)

  // ---------------------------------------------------------------------------
  // Device line helpers
  // ---------------------------------------------------------------------------

  function updateLine(index: number, patch: Partial<DeviceLine>) {
    setDeviceLines((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)))
  }

  function addLine() {
    setDeviceLines((prev) => [...prev, emptyLine()])
  }

  function removeLine(index: number) {
    setDeviceLines((prev) => prev.filter((_, i) => i !== index))
  }

  // ---------------------------------------------------------------------------
  // Reset
  // ---------------------------------------------------------------------------

  function resetForm() {
    setReference('')
    setIntakeDate(todayISO())
    setSupplier('')
    setNotes('')
    setDeviceLines([emptyLine()])
    setErrors({})
    setSuccess(false)
  }

  // ---------------------------------------------------------------------------
  // Submit
  // ---------------------------------------------------------------------------

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setErrors({})
    setLoading(true)

    const payload = {
      reference: reference.trim() || undefined,
      intake_date: intakeDate,
      supplier: supplier.trim(),
      notes: notes.trim() || null,
      device_lines: deviceLines.map((l) => ({
        model: l.model.trim(),
        storage_capacity: l.storage_capacity.trim(),
        series: l.series.trim(),
        grade: l.grade,
        quantity: l.quantity,
        price_ngn: l.price_ngn,
        image_urls: [],
      })),
    }

    try {
      const res = await fetch('/api/inventory/batches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const json = await res.json()

      if (res.ok) {
        const deviceCount: number = (json.devices as unknown[]).length
        toast.success(`Batch created — ${deviceCount} device${deviceCount !== 1 ? 's' : ''} added`)
        setSuccess(true)
        setTimeout(resetForm, 1500)
      } else if (res.status === 400 && json.details) {
        // Map field-level errors from Zod flatten output
        const flat: Record<string, string[]> = json.details
        const mapped: Record<string, string> = {}
        for (const [key, msgs] of Object.entries(flat)) {
          if (Array.isArray(msgs) && msgs.length > 0) {
            mapped[key] = msgs[0]
          }
        }
        setErrors(mapped)
        toast.error('Please fix the highlighted errors')
      } else {
        toast.error(json.error ?? 'Failed to create batch')
      }
    } catch {
      toast.error('Failed to create batch')
    } finally {
      setLoading(false)
    }
  }

  // ---------------------------------------------------------------------------
  // Success state
  // ---------------------------------------------------------------------------

  if (success) {
    return (
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>New stock batch</h2>
            <p>Receive new inventory and record stock movements.</p>
          </div>
        </div>
        <div style={{ padding: '48px 20px', textAlign: 'center' }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: '50%',
              background: '#e4f5ed',
              color: '#24705a',
              display: 'grid',
              placeItems: 'center',
              margin: '0 auto 16px',
            }}
          >
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
              <path
                d="M3.75 9.75L7.5 13.5L14.25 5.25"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <p style={{ fontSize: 13, color: '#273a5a', fontWeight: 600, margin: '0 0 4px' }}>
            Batch created successfully
          </p>
          <p style={{ fontSize: 11, color: '#8994a2', margin: 0 }}>Resetting form…</p>
        </div>
      </section>
    )
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <section className="panel">
      {/* Header */}
      <div className="panel-heading">
        <div>
          <h2>New stock batch</h2>
          <p>Receive new inventory and record stock movements.</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} style={{ padding: '20px' }}>
        {/* ── Batch details ─────────────────────────────────── */}
        <fieldset
          style={{ border: 0, padding: 0, margin: '0 0 24px' }}
        >
          <legend
            style={{
              fontSize: 9,
              fontWeight: 700,
              letterSpacing: '.1em',
              color: '#8994a2',
              textTransform: 'uppercase',
              marginBottom: 14,
              display: 'block',
            }}
          >
            Batch details
          </legend>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '12px 16px',
            }}
          >
            {/* Reference */}
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 10, fontWeight: 650, color: '#35455e' }}>
                Batch reference
              </span>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Auto-generated if empty"
                style={{
                  border: `1px solid ${errors.reference ? '#e06060' : '#d8dde5'}`,
                  borderRadius: 4,
                  padding: '8px 10px',
                  fontSize: 11,
                  color: '#162544',
                  background: 'white',
                  outline: 'none',
                }}
              />
              {errors.reference && (
                <span style={{ fontSize: 9, color: '#c04040' }}>{errors.reference}</span>
              )}
            </label>

            {/* Intake date */}
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 10, fontWeight: 650, color: '#35455e' }}>
                Intake date <span style={{ color: '#c04040' }}>*</span>
              </span>
              <input
                type="date"
                value={intakeDate}
                onChange={(e) => setIntakeDate(e.target.value)}
                required
                style={{
                  border: `1px solid ${errors.intake_date ? '#e06060' : '#d8dde5'}`,
                  borderRadius: 4,
                  padding: '8px 10px',
                  fontSize: 11,
                  color: '#162544',
                  background: 'white',
                  outline: 'none',
                }}
              />
              {errors.intake_date && (
                <span style={{ fontSize: 9, color: '#c04040' }}>{errors.intake_date}</span>
              )}
            </label>

            {/* Supplier */}
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 10, fontWeight: 650, color: '#35455e' }}>
                Supplier <span style={{ color: '#c04040' }}>*</span>
              </span>
              <input
                type="text"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="e.g. Samsung Korea"
                required
                style={{
                  border: `1px solid ${errors.supplier ? '#e06060' : '#d8dde5'}`,
                  borderRadius: 4,
                  padding: '8px 10px',
                  fontSize: 11,
                  color: '#162544',
                  background: 'white',
                  outline: 'none',
                }}
              />
              {errors.supplier && (
                <span style={{ fontSize: 9, color: '#c04040' }}>{errors.supplier}</span>
              )}
            </label>

            {/* Notes */}
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 10, fontWeight: 650, color: '#35455e' }}>Notes</span>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional intake notes"
                rows={1}
                style={{
                  border: '1px solid #d8dde5',
                  borderRadius: 4,
                  padding: '8px 10px',
                  fontSize: 11,
                  color: '#162544',
                  background: 'white',
                  outline: 'none',
                  resize: 'vertical',
                  fontFamily: 'inherit',
                }}
              />
            </label>
          </div>
        </fieldset>

        {/* ── Device lines ───────────────────────────────────── */}
        <fieldset style={{ border: 0, padding: 0, margin: '0 0 24px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 10,
            }}
          >
            <legend
              style={{
                fontSize: 9,
                fontWeight: 700,
                letterSpacing: '.1em',
                color: '#8994a2',
                textTransform: 'uppercase',
              }}
            >
              Device lines
            </legend>
            <button
              type="button"
              className="admin-button subtle"
              onClick={addLine}
              style={{ display: 'flex', alignItems: 'center', gap: 5 }}
            >
              <Plus size={11} />
              Add device line
            </button>
          </div>

          {errors.device_lines && (
            <p style={{ fontSize: 9, color: '#c04040', margin: '0 0 8px' }}>
              {errors.device_lines}
            </p>
          )}

          {/* Table header */}
          <div className="data-table">
            <div
              className="data-row data-head"
              style={{
                gridTemplateColumns:
                  '1.4fr 1fr 1fr .7fr 70px 90px 32px',
              }}
            >
              <span>MODEL</span>
              <span>STORAGE</span>
              <span>SERIES</span>
              <span>GRADE</span>
              <span>QTY</span>
              <span>PRICE (NGN)</span>
              <span />
            </div>

            {deviceLines.map((line, idx) => (
              <div
                key={idx}
                className="data-row"
                style={{
                  gridTemplateColumns:
                    '1.4fr 1fr 1fr .7fr 70px 90px 32px',
                  minHeight: 52,
                  alignItems: 'center',
                }}
              >
                {/* Model */}
                <span>
                  <input
                    type="text"
                    value={line.model}
                    onChange={(e) => updateLine(idx, { model: e.target.value })}
                    placeholder="e.g. Galaxy S24+"
                    required
                    style={{
                      width: '100%',
                      border: '1px solid #d8dde5',
                      borderRadius: 3,
                      padding: '5px 7px',
                      fontSize: 10,
                      color: '#162544',
                      background: 'white',
                      outline: 'none',
                    }}
                  />
                </span>

                {/* Storage */}
                <span>
                  <input
                    type="text"
                    value={line.storage_capacity}
                    onChange={(e) => updateLine(idx, { storage_capacity: e.target.value })}
                    placeholder="e.g. 256 GB"
                    required
                    style={{
                      width: '100%',
                      border: '1px solid #d8dde5',
                      borderRadius: 3,
                      padding: '5px 7px',
                      fontSize: 10,
                      color: '#162544',
                      background: 'white',
                      outline: 'none',
                    }}
                  />
                </span>

                {/* Series */}
                <span>
                  <input
                    type="text"
                    value={line.series}
                    onChange={(e) => updateLine(idx, { series: e.target.value })}
                    placeholder="e.g. S Series"
                    required
                    style={{
                      width: '100%',
                      border: '1px solid #d8dde5',
                      borderRadius: 3,
                      padding: '5px 7px',
                      fontSize: 10,
                      color: '#162544',
                      background: 'white',
                      outline: 'none',
                    }}
                  />
                </span>

                {/* Grade */}
                <span>
                  <select
                    value={line.grade}
                    onChange={(e) =>
                      updateLine(idx, { grade: e.target.value as DeviceLine['grade'] })
                    }
                    required
                    style={{
                      width: '100%',
                      border: '1px solid #d8dde5',
                      borderRadius: 3,
                      padding: '5px 7px',
                      fontSize: 10,
                      color: '#162544',
                      background: 'white',
                      outline: 'none',
                    }}
                  >
                    <option value="A">A</option>
                    <option value="B">B</option>
                    <option value="C">C</option>
                    <option value="Refurbished">Refurbished</option>
                  </select>
                </span>

                {/* Quantity */}
                <span>
                  <input
                    type="number"
                    value={line.quantity}
                    min={1}
                    onChange={(e) =>
                      updateLine(idx, { quantity: parseInt(e.target.value, 10) || 1 })
                    }
                    required
                    style={{
                      width: '100%',
                      border: '1px solid #d8dde5',
                      borderRadius: 3,
                      padding: '5px 7px',
                      fontSize: 10,
                      color: '#162544',
                      background: 'white',
                      outline: 'none',
                    }}
                  />
                </span>

                {/* Price NGN */}
                <span>
                  <input
                    type="number"
                    value={line.price_ngn || ''}
                    min={1}
                    onChange={(e) =>
                      updateLine(idx, { price_ngn: parseInt(e.target.value, 10) || 0 })
                    }
                    placeholder="0"
                    required
                    style={{
                      width: '100%',
                      border: '1px solid #d8dde5',
                      borderRadius: 3,
                      padding: '5px 7px',
                      fontSize: 10,
                      color: '#162544',
                      background: 'white',
                      outline: 'none',
                    }}
                  />
                </span>

                {/* Remove */}
                <span>
                  {deviceLines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeLine(idx)}
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        padding: 4,
                        color: '#a0abb8',
                        display: 'flex',
                        alignItems: 'center',
                      }}
                      aria-label="Remove device line"
                      title="Remove line"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>

          {/* Summary row */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              paddingTop: 10,
              fontSize: 9,
              color: '#8994a2',
            }}
          >
            Total units:{' '}
            <strong style={{ marginLeft: 5, color: '#273a5a' }}>
              {deviceLines.reduce((s, l) => s + (l.quantity || 0), 0)}
            </strong>
          </div>
        </fieldset>

        {/* ── Actions ────────────────────────────────────────── */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button
            type="button"
            className="admin-button subtle"
            onClick={resetForm}
            disabled={loading}
          >
            Reset
          </button>
          <button
            type="submit"
            className="admin-button primary"
            disabled={loading}
          >
            {loading ? 'Saving…' : 'Create batch'}
          </button>
        </div>
      </form>
    </section>
  )
}
