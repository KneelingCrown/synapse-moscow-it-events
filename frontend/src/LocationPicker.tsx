import { useId, useState } from 'react'
import locations from './moscow.json'
import { maxChoices } from './facets'
import { variants } from './options'
import { Icon } from './Icon'

const norm = (s: string) => s.trim().toLowerCase().replaceAll('ё', 'е').replace(/[- ]+/g, ' ')
const collator = new Intl.Collator('ru', { numeric: true })

export function LocationPicker({
  title,
  live,
  selected,
  toggle,
  clear,
}: {
  title: string
  live: string[]
  selected: string[]
  toggle: (value: string) => void
  clear: () => void
}) {
  const [text, set] = useState('')
  const [open, show] = useState(false)
  const id = useId()
  const needle = norm(text)
  const all = open ? variants(live, locations.metro, selected).sort(collator.compare) : []
  const matches = needle ? all.filter((name) => norm(name).includes(needle)) : all
  const full = selected.length >= maxChoices
  return (
    <fieldset className="choice-group location-picker">
      <legend>
        {title}
        <small aria-live="polite">{selected.length} из {maxChoices}</small>
      </legend>
      <button
        className="metro-toggle"
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => show(!open)}
      >
        {open ? 'Свернуть список' : 'Выбрать станции'}
        <Icon name="next" />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <>
            <input
              type="search"
              autoComplete="off"
              aria-label="Поиск станции метро или МЦК"
              placeholder="Найти станцию"
              value={text}
              onChange={(e) => set(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  if (text) set('')
                  else {
                    show(false)
                    e.currentTarget.closest('fieldset')?.querySelector('button')?.focus()
                  }
                }
                if (e.key === 'Enter') {
                  e.preventDefault()
                  const first = matches[0]
                  if (first && !full && !selected.includes(first)) toggle(first)
                }
              }}
            />
            {full && <small role="status">Лимит достигнут. Снимите выбор с одной из станций.</small>}
            {matches.length ? (
              <div key={needle} className="place-list" role="group" aria-label="Станции">
                {matches.map((v) => {
                  const on = selected.includes(v)
                  return (
                    <button
                      type="button"
                      aria-pressed={on}
                      disabled={full && !on}
                      key={v}
                      onClick={() => toggle(v)}
                    >
                      {v}
                      {on && <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true">
                        <path d="m3 10 5 5 9-10" fill="none" stroke="currentColor" strokeWidth="2" />
                      </svg>}
                    </button>
                  )
                })}
              </div>
            ) : <small role="status">Нет совпадений. Попробуйте другое название.</small>}
          </>
        )}
      </div>
      {!!selected.length && (
        <>
          <div className="tokens">
            {selected.map((v) => (
              <button key={v} type="button" aria-label={'Убрать ' + v} onClick={() => toggle(v)}>
                {v} ×
              </button>
            ))}
          </div>
          <button type="button" className="clear-metro" onClick={clear}>Очистить выбор</button>
        </>
      )}
    </fieldset>
  )
}
