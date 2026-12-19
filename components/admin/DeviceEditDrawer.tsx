'use client'

import { useEffect, useState } from 'react'
import { X, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { Device } from '@/lib/admin-data'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Props {
  device: Device
  onClose: () => void
  onSaved: (updated: Device) => void
  onArchived: (id: string) => void
}

const GRADES = ['A', 'B', 'C', 'Refurbished'] as const
const STATUSES = ['Active', 'Low Stock', 'Out of Stock', 'Archived'] as const

const inputStyle: React.CSSProperties = {
  width: '100%',
  border: '1px solid #d8dde5',
  borderRadius: 4,
  padding: '8px 10px',
  fontSize: 11,
  color: '#162544',
  background: 'white',
  outline: 'none',
  boxSizing: 'border-box',
}

const labelStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 5,
  fontSize: 10,
  fontWeight: 650,
  color: '#35455e',
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function DeviceEditDrawer({ device, onClose, onSaved, onArchived }: Props) {
  const [model, setModel]             = useState(device.model)
  const [storage, setStorage]         = useState(device.storage_capacity)
  const [series, setSeries]           = useState(device.series ?? '')
  const [grade, setGrade]             = useState<typeof GRADES[number]>(device.grade as typeof GRADES[number])
  const [status, setStatus]           = useState<typeof STATUSES[number]>(device.status as typeof STATUSES[number])
  const [qty, setQty]                 = useState(device.quantity_available)
  const [price, setPrice]             = useState(device.price_ngn ?? 0)
  const [reason, setReason]           = useState('')
  const [saving, setSaving]           = useState(false)
  const [archiving, setArchiving]     = useState(false)
  const [confirmArchive, setConfirmArchive] = useState(false)

  // Track whether qty changed so we can require a reason
  const qtyChanged = qty !== device.quantity_available

  // Lock scroll while drawer is open
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  // Close on Escape
  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  async function handleSave() {
    if (qtyChanged && !reason.trim()) {
      toast.error('Please add a reason for the quantity change')
      return
    }

    setSaving(true)
    try {
      const payload: Record<string, unknown> = {
        model:              model.trim(),
        storage_capacity:   storage.trim(),
        series:             series.trim(),
        grade,
        status,
        price_ngn:          price,
        quantity_available: qty,
      }
      if (qtyChanged) payload.movement_reason = reason.trim()

      const res = await fetch(`/api/inventory/${device.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Failed to update')
      toast.success('Device updated')
      onSaved(data as Device)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update device')
    } finally {
      setSaving(false)
    }
  }

  async function handleArchive() {
    setArchiving(true)
    try {
      const res = await fetch(`/api/inventory/${device.id}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Failed to archive')
      toast.success('Device archived')
      onArchived(device.id)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to archive device')
    } finally {
      setArchiving(false)
    }
  }

  return (
    <>
      {/* Backdrop */}
      <div
        onClick={onClose}
        style={{
          position: 'fixed', inset: 0, zIndex: 400,
          background: 'rgba(10,20,40,.35)',
          backdropFilter: 'blur(2px)',
        }}
        aria-hidden="true"
      />

      {/* Drawer */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Edit ${device.model}`}
        style={{
          position: 'fixed', top: 0, right: 0, bottom: 0, zIndex: 401,
          width: 400, maxWidth: '95vw',
          background: '#fff',
          borderLeft: '1px solid #e2e8f0',
          boxShadow: '-8px 0 32px rgba(10,20,40,.12)',
          display: 'flex', flexDirection: 'column',
          overflowY: 'auto',
        }}
      >
        {/* Header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '14px 18px', borderBottom: '1px solid #e4e8ed',
          position: 'sticky', top: 0, background: '#fff', zIndex: 1,
        }}>
          <div>
            <h2 style={{ fontSize: 13, fontWeight: 700, margin: 0, color: '#1a2332' }}>Edit device</h2>
            <p style={{ fontSize: 10, color: '#8994a2', margin: '2px 0 0' }}>
              {device.model} · {device.storage_capacity} · Grade {device.grade}
            </p>
          </div>
          <button
            type="button" onClick={onClose} aria-label="Close"
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, color: '#8994a2', display: 'flex', alignItems: 'center' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Form */}
        <div style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>

          {/* Identity */}
          <p style={{ fontSize: 9, fontWeight: 700, letterSpacing: '.08em', color: '#8994a2', textTransform: 'uppercase', margin: 0 }}>
            Identity
          </p>

          <label style={labelStyle}>
            Model
            <input style={inputStyle} value={model} onChange={e => setModel(e.target.value)} required />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label style={labelStyle}>
              Storage
              <input style={inputStyle} value={storage} onChange={e => setStorage(e.target.value)} required />
            </label>
            <label style={labelStyle}>
              Series
              <input style={inputStyle} value={series} onChange={e => setSeries(e.target.value)} placeholder="e.g. S Series" />
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label style={labelStyle}>
              Grade
              <select style={inputStyle} value={grade} onChange={e => setGrade(e.target.value as typeof GRADES[number])}>
                {GRADES.map(g => <option key={g} value={g}>{g}</option>)}
              </select>
            </label>
            <label style={labelStyle}>
              Status
              <select style={inputStyle} value={status} onChange={e => setStatus(e.target.value as typeof STATUSES[number])}>
                {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </div>

          {/* Divider */}
          <div style={{ borderTop: '1px solid #eef1f5', margin: '2px 0' }} />
          <p style={{ fontSize: 9, fontWeight: 700, letterSpacing: '.08em', color: '#8994a2', textTransform: 'uppercase', margin: 0 }}>
            Stock &amp; pricing
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label style={labelStyle}>
              Available qty
              <input
                style={inputStyle}
                type="number" min={0}
                value={qty}
                onChange={e => setQty(parseInt(e.target.value, 10) || 0)}
              />
            </label>
            <label style={labelStyle}>
              Price (NGN)
              <input
                style={inputStyle}
                type="number" min={1}
                value={price}
                onChange={e => setPrice(parseInt(e.target.value, 10) || 0)}
              />
            </label>
          </div>

          {/* Reason — required only if qty changed */}
          {qtyChanged && (
            <label style={labelStyle}>
              Reason for quantity change <span style={{ color: '#c04040' }}>*</span>
              <input
                style={{ ...inputStyle, borderColor: '#93b8e8' }}
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="e.g. Stock count correction, damaged units removed…"
              />
              <span style={{ fontSize: 9, color: '#8994a2', marginTop: 2 }}>
                Required — recorded in the stock movement log.
              </span>
            </label>
          )}

          {/* Reserve note */}
          <p style={{ fontSize: 9, color: '#a0abb8', margin: 0 }}>
            Reserved quantity is managed automatically by the orders system and cannot be edited here.
          </p>
        </div>

        {/* Footer actions */}
        <div style={{
          padding: '14px 18px',
          borderTop: '1px solid #e4e8ed',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
          position: 'sticky', bottom: 0, background: '#fff',
        }}>
          {/* Archive / danger zone */}
          {device.status !== 'Archived' && (
            confirmArchive ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 10, color: '#c04040', fontWeight: 600 }}>Archive this device?</span>
                <button
                  type="button"
                  disabled={archiving}
                  onClick={handleArchive}
                  style={{ fontSize: 10, padding: '4px 10px', borderRadius: 4, background: '#fef2f2', color: '#c04040', border: '1px solid #fca5a5', cursor: 'pointer', fontWeight: 600 }}
                >
                  {archiving ? 'Archiving…' : 'Confirm'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmArchive(false)}
                  style={{ fontSize: 10, padding: '4px 8px', borderRadius: 4, background: 'none', color: '#8994a2', border: '1px solid #e4e8ed', cursor: 'pointer' }}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmArchive(true)}
                style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10, padding: '5px 10px', borderRadius: 4, background: 'none', color: '#a0abb8', border: '1px solid #e4e8ed', cursor: 'pointer' }}
              >
                <Trash2 size={11} /> Archive
              </button>
            )
          )}
          {device.status === 'Archived' && <span />}

          {/* Save / Cancel */}
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={onClose}
              className="admin-button subtle"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="admin-button primary"
            >
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
