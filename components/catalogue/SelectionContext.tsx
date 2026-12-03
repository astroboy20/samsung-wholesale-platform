'use client'

import { createContext, useContext, useState, useCallback } from 'react'

interface SelectionContextValue {
  selected: Record<string, number>
  setQty:   (key: string, qty: number) => void
  clearAll: () => void
}

const SelectionContext = createContext<SelectionContextValue | null>(null)

export function SelectionProvider({ children }: { children: React.ReactNode }) {
  const [selected, setSelected] = useState<Record<string, number>>({})

  const setQty = useCallback((key: string, qty: number) => {
    setSelected(c => ({ ...c, [key]: qty }))
  }, [])

  const clearAll = useCallback(() => setSelected({}), [])

  return (
    <SelectionContext value={{ selected, setQty, clearAll }}>
      {children}
    </SelectionContext>
  )
}

export function useSelection() {
  const ctx = useContext(SelectionContext)
  if (!ctx) throw new Error('useSelection must be used inside SelectionProvider')
  return ctx
}
