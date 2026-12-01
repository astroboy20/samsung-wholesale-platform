import { ChevronDown, Search } from 'lucide-react'

type Props = {
  query:    string
  series:   string
  storage:  string
  sort:     string
  onQuery:   (v: string) => void
  onSeries:  (v: string) => void
  onStorage: (v: string) => void
  onSort:    (v: string) => void
}

export function CatalogueToolbar({ query, series, storage, sort, onQuery, onSeries, onStorage, onSort }: Props) {
  return (
    <div className="catalogue-toolbar">
      <label className="search-field">
        <Search size={17} />
        <input aria-label="Search Samsung models" placeholder="Search models…" value={query} onChange={e => onQuery(e.target.value)} />
      </label>

      <label className="catalog-filter">
        <span>Series</span>
        <select value={series} onChange={e => onSeries(e.target.value)}>
          <option>All series</option>
          <option>S Series</option>
          <option>A Series</option>
          <option>Z Series</option>
          <option>FE Series</option>
          <option>Note Series</option>
        </select>
        <ChevronDown size={13} />
      </label>

      <label className="catalog-filter">
        <span>Storage</span>
        <select value={storage} onChange={e => onStorage(e.target.value)}>
          <option>Any storage</option>
          <option>64GB</option>
          <option>128GB</option>
          <option>256GB</option>
          <option>512GB</option>
          <option>1TB</option>
        </select>
        <ChevronDown size={13} />
      </label>

      <label className="catalog-filter">
        <span>Sort</span>
        <select value={sort} onChange={e => onSort(e.target.value)}>
          <option>Featured</option>
          <option>Name A–Z</option>
          <option>Price: low to high</option>
          <option>Price: high to low</option>
        </select>
        <ChevronDown size={13} />
      </label>
    </div>
  )
}
