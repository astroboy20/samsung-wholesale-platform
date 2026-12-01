type LineValue = { quantity: string; grade: string }

type Props = {
  lines:      Record<string, LineValue>
  updateLine: (key: string, value: null) => void
}

export function QuoteSummary({ lines, updateLine }: Props) {
  const chosen = Object.entries(lines)
  return (
    <div className="quote-summary" aria-live="polite">
      <strong>Your request</strong>
      {chosen.length
        ? (
          <ul>
            {chosen.map(([key, item]) => (
              <li key={key}>
                <span>{key.replace('|', ' · ')}</span>
                <strong>{item.quantity || 0} {item.quantity === '1' ? 'unit' : 'units'}</strong>
                <button type="button" aria-label={`Remove ${key}`} onClick={() => updateLine(key, null)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )
        : <p>Select a model above.</p>
      }
    </div>
  )
}
