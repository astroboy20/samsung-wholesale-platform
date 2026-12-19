'use client'

import { useState, useRef } from 'react'
import { toast } from 'sonner'
import { Image as ImageIcon, Plus, Trash2, Upload, X } from 'lucide-react'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface MediaItem {
  url: string
  public_id: string
  resource_type: 'image' | 'video'
}

interface DeviceLine {
  model: string
  storage_capacity: string
  series: string
  grade: 'A' | 'B' | 'C' | 'Refurbished'
  quantity: number
  price_ngn: number
  media: MediaItem[]
}

function emptyLine(): DeviceLine {
  return {
    model: '',
    storage_capacity: '',
    series: '',
    grade: 'A',
    quantity: 1,
    price_ngn: 0,
    media: [],
  }
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10)
}

// ---------------------------------------------------------------------------
// Cloudinary upload helper
// ---------------------------------------------------------------------------

const CLOUD_NAME = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME ?? ''
const UPLOAD_PRESET = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET ?? ''

async function uploadToCloudinary(file: File): Promise<MediaItem> {
  const isVideo = file.type.startsWith('video/')
  const resourceType = isVideo ? 'video' : 'image'
  const url = `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/${resourceType}/upload`

  const fd = new FormData()
  fd.append('file', file)
  fd.append('upload_preset', UPLOAD_PRESET)

  const res = await fetch(url, { method: 'POST', body: fd })
  if (!res.ok) throw new Error('Cloudinary upload failed')

  const data = await res.json()
  return {
    url: data.secure_url as string,
    public_id: data.public_id as string,
    resource_type: resourceType,
  }
}

// ---------------------------------------------------------------------------
// MediaUpload — per-device-line uploader
// ---------------------------------------------------------------------------

function MediaUpload({
  media,
  onChange,
}: {
  media: MediaItem[]
  onChange: (updated: MediaItem[]) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return
    if (!CLOUD_NAME || !UPLOAD_PRESET) {
      toast.error('Cloudinary is not configured — set NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME and NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET')
      return
    }

    setUploading(true)
    try {
      const results = await Promise.all(Array.from(files).map(uploadToCloudinary))
      onChange([...media, ...results])
      toast.success(`${results.length} file${results.length > 1 ? 's' : ''} uploaded`)
    } catch {
      toast.error('Upload failed — check your Cloudinary configuration')
    } finally {
      setUploading(false)
    }
  }

  function remove(public_id: string) {
    onChange(media.filter(m => m.public_id !== public_id))
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {/* Thumbnail strip */}
      {media.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {media.map(m => (
            <div
              key={m.public_id}
              style={{
                position: 'relative',
                width: 52,
                height: 52,
                borderRadius: 4,
                overflow: 'hidden',
                border: '1px solid #e2e8f0',
                background: '#f8f9fb',
                flexShrink: 0,
              }}
            >
              {m.resource_type === 'video' ? (
                <div style={{
                  width: '100%', height: '100%', display: 'grid',
                  placeItems: 'center', color: '#8994a2', fontSize: 9,
                }}>
                  <ImageIcon size={16} />
                  <span style={{ fontSize: 8, marginTop: 2 }}>video</span>
                </div>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={m.url}
                  alt=""
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              )}
              <button
                type="button"
                onClick={() => remove(m.public_id)}
                aria-label="Remove"
                style={{
                  position: 'absolute', top: 2, right: 2,
                  width: 16, height: 16, borderRadius: '50%',
                  background: 'rgba(0,0,0,.55)', border: 'none',
                  cursor: 'pointer', display: 'grid', placeItems: 'center',
                  color: '#fff', padding: 0,
                }}
              >
                <X size={9} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Upload trigger */}
      <div>
        <input
          ref={inputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          style={{ display: 'none' }}
          onChange={e => handleFiles(e.target.files)}
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 5,
            padding: '5px 10px', borderRadius: 4,
            border: '1px dashed #c8d4e0',
            background: uploading ? '#f8f9fb' : 'white',
            color: uploading ? '#8994a2' : '#3b6fa0',
            fontSize: 10, fontWeight: 600, cursor: uploading ? 'not-allowed' : 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          <Upload size={11} />
          {uploading ? 'Uploading…' : media.length > 0 ? 'Add more' : 'Upload media'}
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Shared input style
// ---------------------------------------------------------------------------

const inputStyle: React.CSSProperties = {
  width: '100%',
  border: '1px solid #d8dde5',
  borderRadius: 3,
  padding: '7px 9px',
  fontSize: 11,
  color: '#162544',
  background: 'white',
  outline: 'none',
  boxSizing: 'border-box',
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * BatchIntakeForm
 *
 * Collects batch details and one or more device lines (with optional
 * Cloudinary image/video uploads), then POSTs to /api/inventory/batches.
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

  // --- Expanded media row index ---
  const [expandedMedia, setExpandedMedia] = useState<number | null>(null)

  // ---------------------------------------------------------------------------
  // Device line helpers
  // ---------------------------------------------------------------------------

  function updateLine(index: number, patch: Partial<DeviceLine>) {
    setDeviceLines(prev => prev.map((l, i) => i === index ? { ...l, ...patch } : l))
  }

  function addLine() {
    setDeviceLines(prev => [...prev, emptyLine()])
  }

  function removeLine(index: number) {
    setDeviceLines(prev => prev.filter((_, i) => i !== index))
    if (expandedMedia === index) setExpandedMedia(null)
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
    setExpandedMedia(null)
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
      device_lines: deviceLines.map(l => ({
        model: l.model.trim(),
        storage_capacity: l.storage_capacity.trim(),
        series: l.series.trim(),
        grade: l.grade,
        quantity: l.quantity,
        price_ngn: l.price_ngn,
        image_urls: l.media.map(m => m.url),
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
        const flat: Record<string, string[]> = json.details
        const mapped: Record<string, string> = {}
        for (const [key, msgs] of Object.entries(flat)) {
          if (Array.isArray(msgs) && msgs.length > 0) mapped[key] = msgs[0]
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
          <div style={{
            width: 40, height: 40, borderRadius: '50%',
            background: '#e4f5ed', color: '#24705a',
            display: 'grid', placeItems: 'center', margin: '0 auto 16px',
          }}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
              <path d="M3.75 9.75L7.5 13.5L14.25 5.25" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <p style={{ fontSize: 13, color: '#273a5a', fontWeight: 600, margin: '0 0 4px' }}>Batch created successfully</p>
          <p style={{ fontSize: 11, color: '#8994a2', margin: 0 }}>Resetting form…</p>
        </div>
      </section>
    )
  }

  // ---------------------------------------------------------------------------
  // Grid column definition
  // ---------------------------------------------------------------------------
  // model gets the most space; media toggle is a fixed button column
  const cols = '2.5fr 1fr 1fr 0.7fr 0.6fr 1fr 36px 36px'

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>New stock batch</h2>
          <p>Receive new inventory and record stock movements.</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} style={{ padding: '20px' }}>

        {/* ── Batch details ─────────────────────────────────── */}
        <fieldset style={{ border: 0, padding: 0, margin: '0 0 24px' }}>
          <legend style={{
            fontSize: 9, fontWeight: 700, letterSpacing: '.1em',
            color: '#8994a2', textTransform: 'uppercase',
            marginBottom: 14, display: 'block',
          }}>
            Batch details
          </legend>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px 16px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 10, fontWeight: 650, color: '#35455e' }}>Batch reference</span>
              <input
                type="text"
                value={reference}
                onChange={e => setReference(e.target.value)}
                placeholder="Auto-generated if empty"
                style={{ ...inputStyle, borderColor: errors.reference ? '#e06060' : '#d8dde5' }}
              />
              {errors.reference && <span style={{ fontSize: 9, color: '#c04040' }}>{errors.reference}</span>}
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 10, fontWeight: 650, color: '#35455e' }}>Intake date <span style={{ color: '#c04040' }}>*</span></span>
              <input
                type="date"
                value={intakeDate}
                onChange={e => setIntakeDate(e.target.value)}
                required
                style={{ ...inputStyle, borderColor: errors.intake_date ? '#e06060' : '#d8dde5' }}
              />
              {errors.intake_date && <span style={{ fontSize: 9, color: '#c04040' }}>{errors.intake_date}</span>}
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 10, fontWeight: 650, color: '#35455e' }}>Supplier <span style={{ color: '#c04040' }}>*</span></span>
              <input
                type="text"
                value={supplier}
                onChange={e => setSupplier(e.target.value)}
                placeholder="e.g. Samsung Korea"
                required
                style={{ ...inputStyle, borderColor: errors.supplier ? '#e06060' : '#d8dde5' }}
              />
              {errors.supplier && <span style={{ fontSize: 9, color: '#c04040' }}>{errors.supplier}</span>}
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 10, fontWeight: 650, color: '#35455e' }}>Notes</span>
              <textarea
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="Optional intake notes"
                rows={1}
                style={{
                  ...inputStyle,
                  resize: 'vertical',
                  fontFamily: 'inherit',
                  height: 34,
                }}
              />
            </label>
          </div>
        </fieldset>

        {/* ── Device lines ───────────────────────────────────── */}
        <fieldset style={{ border: 0, padding: 0, margin: '0 0 24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <legend style={{
              fontSize: 9, fontWeight: 700, letterSpacing: '.1em',
              color: '#8994a2', textTransform: 'uppercase',
            }}>
              Device lines
            </legend>
            <button type="button" className="admin-button subtle" onClick={addLine} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <Plus size={11} /> Add device line
            </button>
          </div>

          {errors.device_lines && (
            <p style={{ fontSize: 9, color: '#c04040', margin: '0 0 8px' }}>{errors.device_lines}</p>
          )}

          <div className="data-table">
            {/* Header */}
            <div className="data-row data-head" style={{ gridTemplateColumns: cols }}>
              <span>MODEL</span>
              <span>STORAGE</span>
              <span>SERIES</span>
              <span>GRADE</span>
              <span>QTY</span>
              <span>PRICE (NGN)</span>
              <span title="Media">MEDIA</span>
              <span />
            </div>

            {deviceLines.map((line, idx) => (
              <div key={idx} style={{ display: 'contents' }}>
                {/* Main row */}
                <div
                  className="data-row"
                  style={{ gridTemplateColumns: cols, alignItems: 'center', minHeight: 48 }}
                >
                  {/* Model — flex so the input fills the full 2.5fr column */}
                  <div style={{ display: 'flex', alignItems: 'center', paddingRight: 4 }}>
                    <input
                      type="text"
                      value={line.model}
                      onChange={e => updateLine(idx, { model: e.target.value })}
                      placeholder="e.g. Galaxy S24+"
                      required
                      style={inputStyle}
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', paddingRight: 4 }}>
                    <input
                      type="text"
                      value={line.storage_capacity}
                      onChange={e => updateLine(idx, { storage_capacity: e.target.value })}
                      placeholder="e.g. 256 GB"
                      required
                      style={inputStyle}
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', paddingRight: 4 }}>
                    <input
                      type="text"
                      value={line.series}
                      onChange={e => updateLine(idx, { series: e.target.value })}
                      placeholder="e.g. S Series"
                      required
                      style={inputStyle}
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', paddingRight: 4 }}>
                    <select
                      value={line.grade}
                      onChange={e => updateLine(idx, { grade: e.target.value as DeviceLine['grade'] })}
                      required
                      style={inputStyle}
                    >
                      <option value="A">A</option>
                      <option value="B">B</option>
                      <option value="C">C</option>
                      <option value="Refurbished">Refurbished</option>
                    </select>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', paddingRight: 4 }}>
                    <input
                      type="number"
                      value={line.quantity}
                      min={1}
                      onChange={e => updateLine(idx, { quantity: parseInt(e.target.value, 10) || 1 })}
                      required
                      style={inputStyle}
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', paddingRight: 4 }}>
                    <input
                      type="number"
                      value={line.price_ngn || ''}
                      min={0}
                      onChange={e => updateLine(idx, { price_ngn: parseInt(e.target.value, 10) || 0 })}
                      placeholder="0"
                      required
                      style={inputStyle}
                    />
                  </div>

                  {/* Media toggle */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <button
                      type="button"
                      onClick={() => setExpandedMedia(expandedMedia === idx ? null : idx)}
                      title={line.media.length > 0 ? `${line.media.length} file(s)` : 'Upload media'}
                      style={{
                        position: 'relative',
                        background: expandedMedia === idx ? '#eaf2ff' : 'none',
                        border: `1px solid ${expandedMedia === idx ? '#93b8e8' : '#d8dde5'}`,
                        borderRadius: 4,
                        cursor: 'pointer',
                        padding: '5px 7px',
                        display: 'flex',
                        alignItems: 'center',
                        color: expandedMedia === idx ? '#1a60b0' : '#8994a2',
                      }}
                      aria-label="Toggle media upload"
                    >
                      <ImageIcon size={13} />
                      {line.media.length > 0 && (
                        <span style={{
                          position: 'absolute', top: -5, right: -5,
                          width: 14, height: 14, borderRadius: '50%',
                          background: '#0244B1', color: '#fff',
                          fontSize: 8, fontWeight: 700,
                          display: 'grid', placeItems: 'center',
                          border: '1px solid #fff',
                        }}>
                          {line.media.length}
                        </span>
                      )}
                    </button>
                  </div>

                  {/* Remove */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {deviceLines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeLine(idx)}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, color: '#a0abb8', display: 'flex', alignItems: 'center' }}
                        aria-label="Remove device line"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Expanded media row */}
                {expandedMedia === idx && (
                  <div style={{
                    gridColumn: '1 / -1',
                    padding: '12px 16px 16px',
                    background: '#f8fafc',
                    borderTop: '1px solid #eef1f5',
                    borderBottom: '1px solid #eef1f5',
                  }}>
                    <p style={{ fontSize: 9, fontWeight: 700, letterSpacing: '.08em', color: '#8994a2', textTransform: 'uppercase', margin: '0 0 10px' }}>
                      Media for {line.model || `line ${idx + 1}`}
                    </p>
                    <MediaUpload
                      media={line.media}
                      onChange={updated => updateLine(idx, { media: updated })}
                    />
                    <p style={{ fontSize: 9, color: '#a0abb8', margin: '10px 0 0' }}>
                      Accepts images and videos. Files are uploaded to Cloudinary and the URLs are stored with this device.
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 10, fontSize: 9, color: '#8994a2' }}>
            Total units:{' '}
            <strong style={{ marginLeft: 5, color: '#273a5a' }}>
              {deviceLines.reduce((s, l) => s + (l.quantity || 0), 0)}
            </strong>
          </div>
        </fieldset>

        {/* ── Actions ────────────────────────────────────────── */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="admin-button subtle" onClick={resetForm} disabled={loading}>
            Reset
          </button>
          <button type="submit" className="admin-button primary" disabled={loading}>
            {loading ? 'Saving…' : 'Create batch'}
          </button>
        </div>
      </form>
    </section>
  )
}
