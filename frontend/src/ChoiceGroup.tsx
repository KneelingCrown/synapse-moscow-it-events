import { useState, type ReactNode } from 'react'
import { maxChoices } from './facets'

export function ChoiceGroup({
  title,
  items,
  selected,
  render,
  count = false,
}: {
  title: string
  items: string[]
  selected: string[]
  render: (value: string, on: boolean, disabled: boolean) => ReactNode
  count?: boolean
}) {
  const [all, show] = useState(false)
  if (!items.length) return null
  const full = selected.length >= maxChoices
  const short = items.filter((value, index) => index < 6 || selected.includes(value))
  const compact = items.length > 9 && short.length < items.length
  return (
    <fieldset className="choice-group">
      <legend>
        {title}
        {(count || items.length > maxChoices) && (
          <small aria-live="polite">
            {' '}
            {selected.length} из {maxChoices}
          </small>
        )}
      </legend>
      <div className="tokens">
        {(compact && !all ? short : items).map((value) => {
          const on = selected.includes(value)
          return render(value, on, full && !on)
        })}
        {compact && (
          <button className="more" type="button" aria-expanded={all} onClick={() => show(!all)}>
            {all ? 'Свернуть' : 'Ещё ' + (items.length - short.length)}
          </button>
        )}
      </div>
      {full && (
        <small role="status">Чтобы выбрать другой вариант, снимите один из выбранных.</small>
      )}
    </fieldset>
  )
}
