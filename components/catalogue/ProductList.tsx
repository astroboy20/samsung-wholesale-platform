'use client'

import { useMemo, useState } from 'react'
import { StaggerList, StaggerItem } from '@/components/motion'
import { ProductCard } from './ProductCard'
import { CatalogueToolbar } from './CatalogueToolbar'
import { BulkEnquiry } from './BulkEnquiry'
import { phones } from '@/lib/phones'

export function ProductList({ compact = false, initialSeries = 'All series' }: { compact?: boolean; initialSeries?: string }) {
  const [query, setQuery]       = useState('')
  const [series, setSeries]     = useState(initialSeries)
  const [storage, setStorage]   = useState('Any storage')
  const [sort, setSort]         = useState('Featured')
  const [selected, setSelected] = useState<Record<string, number>>({})

  const filtered = useMemo(() => {
    const result = phones.filter(p =>
      `${p.model} ${p.series}`.toLowerCase().includes(query.toLowerCase()) &&
      (series === 'All series' || p.series === series) &&
      (storage === 'Any storage' || p.storage === storage)
    )
    if (sort === 'Name A–Z')           return [...result].sort((a, b) => a.model.localeCompare(b.model))
    if (sort === 'Price: low to high') return [...result].sort((a, b) => a.price - b.price)
    if (sort === 'Price: high to low') return [...result].sort((a, b) => b.price - a.price)
    return result
  }, [query, series, storage, sort])

  const setQty = (key: string, qty: number) =>
    setSelected(c => ({ ...c, [key]: qty }))

  const clearFilters = () => { setQuery(''); setSeries('All series'); setStorage('Any storage'); setSort('Featured') }

  return (
    <div className="catalogue-area" id="catalogue">
      {!compact && (
        <CatalogueToolbar
          query={query} series={series} storage={storage} sort={sort}
          onQuery={setQuery} onSeries={setSeries} onStorage={setStorage} onSort={setSort}
        />
      )}

      <StaggerList className="stock-grid">
        {filtered.slice(0, compact ? 4 : undefined).map(phone => (
          <StaggerItem key={`${phone.model}-${phone.storage}`}>
            <ProductCard phone={phone} compact={compact} />
          </StaggerItem>
        ))}
      </StaggerList>

      {filtered.length === 0 && (
        <div className="empty-results">
          <strong>No matching models</strong>
          <button onClick={clearFilters}>Clear filters</button>
        </div>
      )}

      {!compact && (
        <BulkEnquiry phones={filtered} selected={selected} onSet={setQty} />
      )}
    </div>
  )
}
