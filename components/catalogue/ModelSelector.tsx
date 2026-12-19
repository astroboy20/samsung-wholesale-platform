import { Photo } from '@/components/ui/Photo'
import { phones, formatPrice } from '@/lib/phones'

type LineValue = { quantity: string; grade: string }

type Props = {
  lines:      Record<string, LineValue>
  updateLine: (key: string, value: LineValue | null) => void
}

const GRADE_OPTIONS = ['Any grade', 'Grade A', 'Grade B', 'Grade C', 'Refurbished']

export function ModelSelector({ lines, updateLine }: Props) {
  return (
    <fieldset className="quote-models">
      <legend>Models &amp; quantities</legend>
      <div className="quote-models-grid">
        {phones.map(phone => {
          const key        = `${phone.model}|${phone.storage}`
          const isSelected = Boolean(lines[key])
          return (
            <div className={isSelected ? 'quote-model selected' : 'quote-model'} key={key}>
              <label className="quote-model-select">
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={e => updateLine(key, e.target.checked ? { quantity: '1', grade: 'Any grade' } : null)}
                />
                <span className="quote-model-thumb">
                  <Photo src={phone.image} alt="" sizes="56px" />
                </span>
                <span className="quote-model-name">
                  <b>{phone.model}</b>
                  <small>{phone.storage}</small>
                </span>
              </label>
              <span className="quote-model-price">{formatPrice(phone.price)}</span>
              {isSelected && (
                <div className="quote-model-options">
                  <label>
                    Qty
                    <input
                      aria-label={`${phone.model} quantity`}
                      required
                      min="1"
                      type="number"
                      value={lines[key].quantity}
                      onChange={e => updateLine(key, { ...lines[key], quantity: e.target.value })}
                    />
                  </label>
                  <label>
                    Grade
                    <select
                      aria-label={`${phone.model} grade preference`}
                      value={lines[key].grade}
                      onChange={e => updateLine(key, { ...lines[key], grade: e.target.value })}
                    >
                      {GRADE_OPTIONS.map(g => (
                        <option key={g} value={g}>{g}</option>
                      ))}
                    </select>
                  </label>
                  <button type="button" className="remove-quote-line" onClick={() => updateLine(key, null)}>
                    Remove
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </fieldset>
  )
}
