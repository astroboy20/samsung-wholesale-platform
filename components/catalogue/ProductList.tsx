'use client'

import { useMemo, useState } from 'react'
import { StaggerList, StaggerItem } from '@/components/motion'
import { ProductCard } from './ProductCard'
import { CatalogueToolbar } from './CatalogueToolbar'
import { useSelection } from './SelectionContext'
import type { Device } from '@/lib/supabase/types'

interface ProductListProps {
  devices?: Device[]
  compact?: boolean
  initialSeries?: string
}

export function ProductList({ devices = [], compact = false, initialSeries = 'All series' }: ProductListProps) {
  const [query, setQuery]     = useState('')
  const [series, setSeries]   = useState(initialSeries)
  const [storage, setStorage] = useState('Any storage')
  const [sort, setSort]       = useState('Featured')

  const { selected, setQty } = useSelection()

  const filtered = useMemo(() => {
    const result = devices.filter(d =>
      `${d.model} ${d.series}`.toLowerCase().includes(query.toLowerCase()) &&
      (series === 'All series' || d.series === series) &&
      (storage === 'Any storage' || d.storage_capacity === storage)
    )
    if (sort === 'Name A–Z')           return [...result].sort((a, b) => a.model.localeCompare(b.model))
    if (sort === 'Price: low to high') return [...result].sort((a, b) => a.price_ngn - b.price_ngn)
    if (sort === 'Price: high to low') return [...result].sort((a, b) => b.price_ngn - a.price_ngn)
    return result
  }, [devices, query, series, storage, sort])

  const clearFilters = () => {
    setQuery('')
    setSeries('All series')
    setStorage('Any storage')
    setSort('Featured')
  }

  return (
    <div className="catalogue-area" id="catalogue">
      {!compact && (
        <CatalogueToolbar
          query={query} series={series} storage={storage} sort={sort}
          onQuery={setQuery} onSeries={setSeries} onStorage={setStorage} onSort={setSort}
        />
      )}

      <StaggerList className="stock-grid">
        {filtered.slice(0, compact ? 4 : undefined).map(device => {
          const key = `${device.model}|${device.storage_capacity}`
          return (
            <StaggerItem key={device.id}>
              <ProductCard
                device={device}
                compact={compact}
                qty={selected[key] || 0}
                onSetQty={setQty}
              />
            </StaggerItem>
          )
        })}
      </StaggerList>

      {filtered.length === 0 && (
        <div className="empty-results">
          <strong>No matching models</strong>
          <button onClick={clearFilters}>Clear filters</button>
        </div>
      )}
    </div>
  )
}
