'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { MoreHorizontal, Search, SlidersHorizontal } from 'lucide-react'
import { toast } from 'sonner'
import type { Device } from '@/lib/admin-data'
import DeviceEditDrawer from './DeviceEditDrawer'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type TabLabel = 'All stock' | 'Active' | 'Low Stock' | 'Out of Stock' | 'Archived'

const TABS: TabLabel[] = ['All stock', 'Active', 'Low Stock', 'Out of Stock', 'Archived']

const PAGE_SIZE = 20

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
  } catch {
    return iso
  }
}

function StatusBadge({ status }: { status: Device['status'] }) {
  if (status === 'Low Stock') {
    return (
      <em className="stock-status low">
        <i />
        Low stock
      </em>
    )
  }
  if (status === 'Out of Stock') {
    return (
      <em className="stock-status out">
        <i />
        Out of stock
      </em>
    )
  }
  if (status === 'Archived') {
    return (
      <em className="stock-status" style={{ color: '#8b95a4' }}>
        <i style={{ background: '#c0c8d2' }} />
        Archived
      </em>
    )
  }
  // Active
  return (
    <em className="stock-status">
      <i />
      Active
    </em>
  )
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

interface Props {
  initialDevices: Device[]
}

export default function InventoryTable({ initialDevices }: Props) {
  const router = useRouter()
  const [devices, setDevices] = useState<Device[]>(initialDevices)
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [activeTab, setActiveTab] = useState<TabLabel>('All stock')
  const [seriesFilter] = useState('')
  const [gradeFilter] = useState('')
  const [page, setPage] = useState(1)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [editingDevice, setEditingDevice] = useState<Device | null>(null)

  // Debounce ref
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Count of Low Stock devices across the full current list
  const lowStockCount = devices.filter((d) => d.status === 'Low Stock').length

  // ---------------------------------------------------------------------------
  // Fetch from API
  // ---------------------------------------------------------------------------

  const fetchDevices = useCallback(
    async (opts: {
      tab: TabLabel
      model: string
      series: string
      grade: string
    }) => {
      setLoading(true)
      try {
        const params = new URLSearchParams()
        if (opts.tab !== 'All stock') params.set('status', opts.tab)
        if (opts.model) params.set('model', opts.model)
        if (opts.series) params.set('series', opts.series)
        if (opts.grade) params.set('grade', opts.grade)

        const qs = params.toString() ? `?${params.toString()}` : ''
        const res = await fetch(`/api/inventory${qs}`)
        if (!res.ok) throw new Error('Failed to fetch inventory')
        const data: Device[] = await res.json()
        setDevices(data)
        setPage(1)
        setSelectedIds(new Set())
      } catch {
        toast.error('Could not load inventory. Please try again.')
      } finally {
        setLoading(false)
      }
    },
    [],
  )

  // ---------------------------------------------------------------------------
  // Tab change — immediate fetch
  // ---------------------------------------------------------------------------

  function handleTabChange(tab: TabLabel) {
    setActiveTab(tab)
    fetchDevices({ tab, model: query, series: seriesFilter, grade: gradeFilter })
  }

  // ---------------------------------------------------------------------------
  // Search — debounced 300 ms
  // ---------------------------------------------------------------------------

  function handleSearchChange(value: string) {
    setQuery(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      fetchDevices({
        tab: activeTab,
        model: value,
        series: seriesFilter,
        grade: gradeFilter,
      })
    }, 300)
  }

  // Cleanup debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [])

  // ---------------------------------------------------------------------------
  // Pagination (client-side slice)
  // ---------------------------------------------------------------------------

  const totalDevices = devices.length
  const totalPages = Math.max(1, Math.ceil(totalDevices / PAGE_SIZE))
  const startIdx = (page - 1) * PAGE_SIZE
  const endIdx = Math.min(startIdx + PAGE_SIZE, totalDevices)
  const pageDevices = devices.slice(startIdx, endIdx)

  // ---------------------------------------------------------------------------
  // Select-all logic (page scope)
  // ---------------------------------------------------------------------------

  const allPageSelected =
    pageDevices.length > 0 && pageDevices.every((d) => selectedIds.has(d.id))

  function toggleSelectAll() {
    if (allPageSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        pageDevices.forEach((d) => next.delete(d.id))
        return next
      })
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        pageDevices.forEach((d) => next.add(d.id))
        return next
      })
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  function handleActionClick(device: Device) {
    setEditingDevice(device)
  }

  function handleAddInventory() {
    router.push('/admin/stock-intake')
  }

  function handleExport() {
    if (devices.length === 0) {
      toast.error('No devices to export')
      return
    }

    const headers = [
      'Model', 'Storage', 'Series', 'Grade', 'Status',
      'Available', 'Reserved', 'Price (NGN)', 'Batch ID', 'Updated',
    ]

    const rows = devices.map(d => [
      d.model,
      d.storage_capacity,
      d.series ?? '',
      d.grade,
      d.status,
      d.quantity_available,
      d.quantity_reserved,
      d.price_ngn ?? '',
      d.batch_id ?? '',
      d.updated_at ? new Date(d.updated_at).toLocaleDateString('en-GB') : '',
    ])

    const csvContent = [headers, ...rows]
      .map(row =>
        row.map(cell => {
          const str = String(cell ?? '')
          // Wrap in quotes if the value contains a comma, quote, or newline
          return str.includes(',') || str.includes('"') || str.includes('\n')
            ? `"${str.replace(/"/g, '""')}"`
            : str
        }).join(',')
      )
      .join('\n')

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const tab = activeTab === 'All stock' ? 'all' : activeTab.toLowerCase().replace(/ /g, '-')
    a.href = url
    a.download = `boadel-inventory-${tab}-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    toast.success(`Exported ${devices.length} device${devices.length !== 1 ? 's' : ''} to CSV`)
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="inventory-panel">
      {/* Device edit drawer */}
      {editingDevice && (
        <DeviceEditDrawer
          device={editingDevice}
          onClose={() => setEditingDevice(null)}
          onSaved={(updated) => {
            setDevices(prev => prev.map(d => d.id === updated.id ? updated : d))
            setEditingDevice(null)
          }}
          onArchived={(id) => {
            setDevices(prev => prev.filter(d => d.id !== id))
            setEditingDevice(null)
          }}
        />
      )}
      {/* Toolbar */}
      <div className="inventory-toolbar">
        {/* Tab row */}
        <div className="tab-row">
          {TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              className={`inventory-tab${activeTab === tab ? ' selected' : ''}`}
              onClick={() => handleTabChange(tab)}
            >
              {tab}
              {tab === 'Low Stock' && lowStockCount > 0 && (
                <i>{lowStockCount}</i>
              )}
            </button>
          ))}
        </div>

        {/* Search + actions */}
        <div className="inventory-tools">
          {loading && (
            <span style={{ fontSize: 8, color: '#8994a2', marginRight: 4 }}>
              Loading…
            </span>
          )}
          <label htmlFor="inv-search">
            <Search size={11} />
            <input
              id="inv-search"
              type="text"
              placeholder="Search model…"
              value={query}
              onChange={(e) => handleSearchChange(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="inventory-tab"
            style={{ padding: '0 8px', height: 28, border: '1px solid #e4e8ed', borderRadius: 3 }}
            title="Filters"
          >
            <SlidersHorizontal size={11} />
          </button>
          <button
            type="button"
            className="inventory-tab"
            style={{ padding: '0 8px', height: 28, border: '1px solid #e4e8ed', borderRadius: 3 }}
            onClick={handleExport}
          >
            Export
          </button>
          <button
            type="button"
            className="inventory-tab selected"
            style={{ padding: '0 10px', height: 28, border: '1px solid #c5d4e8', borderRadius: 3, background: '#eaf2fc' }}
            onClick={handleAddInventory}
          >
            + Add inventory
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="data-table">
        {/* Header row */}
        <div className="data-row data-head inventory-row">
          <span>
            <input
              type="checkbox"
              checked={allPageSelected}
              onChange={toggleSelectAll}
              aria-label="Select all on page"
            />
          </span>
          <span>DEVICE</span>
          <span>GRADE</span>
          <span>BATCH REF</span>
          <span>AVAILABLE</span>
          <span>RESERVED</span>
          <span>STATUS</span>
          <span />
        </div>

        {/* Data rows */}
        {pageDevices.length === 0 && !loading && (
          <div
            style={{
              padding: '32px 16px',
              textAlign: 'center',
              color: '#8994a2',
              fontSize: 9,
            }}
          >
            No devices found.
          </div>
        )}

        {pageDevices.map((device) => (
          <div key={device.id} className="data-row inventory-row">
            {/* Checkbox */}
            <span>
              <input
                type="checkbox"
                checked={selectedIds.has(device.id)}
                onChange={() => toggleSelect(device.id)}
                aria-label={`Select ${device.model}`}
              />
            </span>

            {/* Device */}
            <span className="device-name">
              <b>{device.model}</b>
              <small>
                {device.storage_capacity} · Updated {formatDate(device.updated_at)}
              </small>
            </span>

            {/* Grade */}
            <span>
              <em className="grade-badge">{device.grade}</em>
            </span>

            {/* Batch Ref */}
            <span className="mono">
              {device.batch_id ?? '—'}
            </span>

            {/* Available */}
            <span>
              <b>{device.quantity_available}</b>
            </span>

            {/* Reserved */}
            <span>{device.quantity_reserved}</span>

            {/* Status */}
            <span>
              <StatusBadge status={device.status} />
            </span>

            {/* Actions */}
            <span>
              <button
                type="button"
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: 4,
                  color: '#8994a2',
                  display: 'flex',
                  alignItems: 'center',
                }}
                onClick={() => handleActionClick(device)}
                aria-label={`Actions for ${device.model}`}
              >
                <MoreHorizontal size={14} />
              </button>
            </span>
          </div>
        ))}
      </div>

      {/* Pagination footer */}
      <div className="table-foot">
        <span>
          {totalDevices === 0
            ? 'No devices'
            : `Showing ${startIdx + 1}–${endIdx} of ${totalDevices} device${totalDevices !== 1 ? 's' : ''}`}
        </span>
        <div>
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            ← Previous
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next →
          </button>
        </div>
      </div>
    </div>
  )
}
