import { useState, type ReactNode } from 'react'
import type { EventSummary } from './api/events'
type Entry = { id: number; event: EventSummary; warning?: string; status?: string }
export function Schedule<T extends Entry>({
  items,
  render,
}: {
  items: T[]
  render: (item: T) => ReactNode
}) {
  const [day, set] = useState('')
  const [month, view] = useState('')
  const [today] = useState(() =>
    new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' }).slice(0, 7),
  )
  const first = items[0]?.event.starts_at.slice(0, 7) || today
  const current = new Date((month || first) + '-01T12:00:00Z')
  const [year, m] = [current.getUTCFullYear(), current.getUTCMonth()]
  const size = new Date(Date.UTC(year, m + 1, 0)).getUTCDate()
  const visible = items.filter((i) => !day || i.event.starts_at.startsWith(day))
  function turn(dir: number) {
    view(new Date(Date.UTC(year, m + dir, 1)).toISOString().slice(0, 7))
    set('')
  }
  return (
    <>
      <details>
        <summary>Календарь</summary>
        <div className="pair">
          <button aria-label="Предыдущий месяц" onClick={() => turn(-1)}>
            ←
          </button>
          <strong>
            {current.toLocaleDateString('ru-RU', {
              month: 'long',
              year: 'numeric',
              timeZone: 'UTC',
            })}
          </strong>
          <button aria-label="Следующий месяц" onClick={() => turn(1)}>
            →
          </button>
        </div>
        <div className="month">
          {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => (
            <small key={d}>{d}</small>
          ))}
          {Array.from({ length: size }, (_, i) => {
            const key = (month || first) + '-' + String(i + 1).padStart(2, '0')
            const events = items.filter((x) => x.event.starts_at.startsWith(key))
            const markers = events.map((x) => (x.warning ? '!' : x.status === 'open' ? '○' : '●'))
            return (
              <button
                key={key}
                disabled={!events.length}
                style={i ? {} : { gridColumn: ((current.getUTCDay() + 6) % 7) + 1 }}
                aria-pressed={day === key}
                onClick={() => set(day === key ? '' : key)}
              >
                {i + 1}
                <b>{Array.from(new Set(markers))}</b>
              </button>
            )
          })}
        </div>
        <small>● План　○ Опрос　! Проверьте время</small>
      </details>
      {day && <button onClick={() => set('')}>Все дни</button>}
      {visible.map((item) => (
        <div className="stack" key={item.id}>
          {item.warning && <small>{item.warning}</small>}
          {render(item)}
        </div>
      ))}
    </>
  )
}
