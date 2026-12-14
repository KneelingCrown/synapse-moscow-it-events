import { useState } from 'react'
import locations from './moscow.json'
import { maxChoices } from './facets'
import { variants } from './options'

const norm = (s: string) => s.trim().toLowerCase().replaceAll('ё', 'е').replace(/[- ]+/g, ' ')
export function LocationPicker({
  field,
  title,
  live,
  selected,
  toggle,
}: {
  field: 'district' | 'metro'
  title: string
  live: string[]
  selected: string[]
  toggle: (value: string) => void
}) {
  const [text, set] = useState('')
  const [current, mark] = useState(-1)
  const [open, show] = useState(false)
  const needle = norm(text)
  const all = variants(live, locations[field], selected)
  const matches = all
    .filter((x) => !selected.includes(x) && norm(x).includes(needle))
    .sort(
      (a, b) =>
        Number(norm(b).startsWith(needle)) - Number(norm(a).startsWith(needle)) ||
        a.localeCompare(b, 'ru'),
    )
  const full = selected.length >= maxChoices
  const id = 'radar-' + field
  function close() {
    mark(-1)
    show(false)
  }
  function choose(value: string) {
    toggle(value)
    set('')
    close()
  }
  function step(delta: number) {
    show(true)
    const index = Math.min(matches.length - 1, Math.max(0, current + delta))
    mark(index)
    requestAnimationFrame(() =>
      document.getElementById(id + '-' + index)?.scrollIntoView({ block: 'nearest' }),
    )
  }
  return (
    <fieldset
      className="choice-group location-picker"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close()
      }}
    >
      <legend>
        {title}
        {!!selected.length && (
          <small>
            {selected.length} из {maxChoices}
          </small>
        )}
      </legend>
      {!!selected.length && (
        <div className="tokens">
          {selected.map((v) => (
            <button key={v} type="button" aria-label={'Убрать ' + v} onClick={() => toggle(v)}>
              {v} ×
            </button>
          ))}
        </div>
      )}
      <input
        id={id}
        type="search"
        autoComplete="off"
        aria-label={title}
        aria-expanded={open && !full}
        role="combobox"
        aria-controls={id + '-list'}
        aria-autocomplete="list"
        aria-activedescendant={
          open && current >= 0 && matches[current] ? id + '-' + current : undefined
        }
        placeholder={field === 'metro' ? 'Найти станцию метро или МЦК' : 'Найти район'}
        value={text}
        disabled={full}
        onFocus={() => show(true)}
        onClick={() => show(true)}
        onChange={(e) => {
          set(e.target.value)
          mark(-1)
          show(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.preventDefault()
            close()
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            step(e.key === 'ArrowDown' ? 1 : -1)
          }
          if (e.key === 'Enter' && open && matches.length) {
            e.preventDefault()
            choose(matches[current] || matches[0])
          }
        }}
      />
      {full && <small>Чтобы выбрать другой вариант, уберите один из выбранных.</small>}
      <div
        role="listbox"
        aria-label={title}
        hidden={!open || full}
        id={id + '-list'}
        className="place-list"
      >
        {open &&
          !full &&
          matches.map((v, index) => (
            <button
              type="button"
              role="option"
              tabIndex={-1}
              id={id + '-' + index}
              aria-selected={current === index}
              key={v}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(v)}
            >
              {v}
            </button>
          ))}
      </div>
      {open && !full && !matches.length && (
        <small role="status">Нет совпадений. Попробуйте другое название.</small>
      )}
    </fieldset>
  )
}
