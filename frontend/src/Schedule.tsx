import { Icon } from './Icon'
import { useState, type ReactNode } from 'react'
import { useSwipe } from './motion.ts'
import { moscowDay } from './scheduleTime'
import type { EventSummary } from './api/events'
type Entry = { id: number; event: EventSummary; warning?: boolean; status?: string }
export function Schedule<T extends Entry>({
  items,
  now,
  render,
}: {
  now: number
  items: T[]
  render: (item: T) => ReactNode
}) {
  const [day, set] = useState('')
  const [month, view] = useState('')
  const today = moscowDay(new Date(now).toISOString())
  const byDay = new Map<string, T[]>()
  for (const item of items) {
    const key = moscowDay(item.event.starts_at)
    const group = byDay.get(key)
    if (group) group.push(item)
    else byDay.set(key, [item])
  }
  const first = today.slice(0, 7)
  const current = new Date((month || first) + '-01T12:00:00Z')
  const [year, m] = [current.getUTCFullYear(), current.getUTCMonth()]
  const size = new Date(Date.UTC(year, m + 1, 0)).getUTCDate()
  const visible = day ? (byDay.get(day) ?? []) : items
  const [direction, setDirection] = useState(0)
  const swipe = useSwipe(turn)
  function turn(dir: number) {
    set('')
    setDirection(dir)
    view(new Date(Date.UTC(year, m + dir, 1)).toISOString().slice(0, 7))
  }
  return (
    <>
      <section aria-label="Календарь" className="sheet schedule">
        <div className="pair">
          <button aria-label="Предыдущий месяц" onClick={() => turn(-1)}>
            <Icon name="back" />
          </button>
          <strong aria-live="polite">
            {current.toLocaleDateString('ru-RU', {
              month: 'long',
              year: 'numeric',
              timeZone: 'UTC',
            })}
          </strong>
          <button aria-label="Следующий месяц" onClick={() => turn(1)}>
            <Icon name="next" />
          </button>
        </div>
        <div className="month" key={month || first} data-direction={direction} {...swipe}>
          {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => (
            <small key={d}>{d}</small>
          ))}
          {Array.from({ length: size }, (_, i) => {
            const key = (month || first) + '-' + String(i + 1).padStart(2, '0')
            const events = byDay.get(key) ?? []
            const markers = events.map((x) => (x.warning ? '!' : x.status === 'open' ? '○' : '●'))
            return (
              <button
                key={key}
                aria-current={key === today ? 'date' : undefined}
                aria-label={
                  key +
                  (events.length ? ' · Событий ' + events.length : '') +
                  (markers.includes('!') ? ' · Проверьте время' : '')
                }
                data-kind={
                  markers.includes('!')
                    ? 'warning'
                    : markers.includes('●')
                      ? 'plan'
                      : markers.length
                        ? 'poll'
                        : undefined
                }
                disabled={!events.length}
                style={i ? {} : { gridColumn: ((current.getUTCDay() + 6) % 7) + 1 }}
                aria-pressed={day === key}
                onClick={() => set(day === key ? '' : key)}
              >
                {i + 1}
                <b aria-hidden="true">{Array.from(new Set(markers))}</b>
              </button>
            )
          })}
        </div>
        <div className="calendar-key">
          <small>● План</small>
          {items.some((i) => i.status === 'open') && <small>○ Опрос</small>}
          {items.some((i) => i.warning) && <small>! Проверьте время</small>}
          {month && month !== first && (
            <button
              onClick={() => {
                view('')
                set('')
              }}
            >
              Сегодня
            </button>
          )}
        </div>
      </section>
      {day && (
        <div className="pair">
          <strong aria-live="polite">
            {new Date(day + 'T12:00:00Z').toLocaleDateString('ru-RU', {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
              timeZone: 'Europe/Moscow',
            })}
          </strong>
          <button onClick={() => set('')}>Все дни</button>
        </div>
      )}
      {day && !visible.length && <p>На выбранный день событий нет.</p>}
      {visible.map((item) => (
        <div className="stack" key={item.id}>
          {render(item)}
        </div>
      ))}
    </>
  )
}
