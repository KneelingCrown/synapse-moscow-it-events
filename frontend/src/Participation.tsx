import { Icon } from './Icon'
import { useClock } from './useData'
import { useEffect, useState, type ReactNode } from 'react'
import { write } from './api/catalog'
import type { EventDetail } from './api/events'
import { date } from './presentation'
import { useAction, useData, useList } from './useData'
import { Wait, ErrorLine } from './Shared'

export type Reminder = {
  id: number
  event_id: number
  preset: string
  kind: string
  state: string
  scheduled_at: string
  needs_review: boolean
}
const presets: Record<string, string> = {
  week: 'За неделю',
  day: 'За сутки',
  morning: 'В 09:00 МСК',
  '3h': 'За 3 часа',
  '1h': 'За час',
  custom: 'Выбрать время',
}
function valid(key: string, target: string, now: number) {
  const at = Date.parse(target)
  const hours: Record<string, number> = { week: 168, day: 24, '3h': 3, '1h': 1 }
  if (key === 'custom') return at > now
  const ms =
    key === 'morning'
      ? Date.parse(target.slice(0, 10) + 'T09:00:00+03:00')
      : at - hours[key] * 3600000
  return ms > now && ms < at
}
export function Participation({
  id,
  share,
  organizer = false,
  event,
}: {
  id: number
  share?: ReactNode
  organizer?: boolean
  event?: EventDetail
}) {
  const detail = useData<EventDetail>(event ? '' : 'events/' + id + '/')
  const e = event || detail.data
  const [mode, set] = useState('')
  if (!e) return <Wait state={detail} />
  return (
    <div className="stack event-controls">
      {organizer &&
        e.registration !== 'closed' &&
        /^https?:\/\//i.test(e.registration_url || '') && (
          <a className="solid" href={e.registration_url!} target="_blank" rel="noreferrer">
            {e.registration === 'open' ? 'К организатору' : 'Уточнить у организатора'} <Icon name="external" />
          </a>
        )}
      <div className="switches event-actions">
        {['Напомнить', 'В календарь', ...(share ? ['Поделиться'] : [])].map((item) => (
          <button
            key={item}
            aria-expanded={mode === item}
            onClick={() => set(mode === item ? '' : item)}
          >
            {item}
          </button>
        ))}
      </div>
      {mode === 'Поделиться' && share}
      {mode === 'Напомнить' && <Reminders event={e} />}
      {mode === 'В календарь' && <Calendar event={e} />}
    </div>
  )
}
function Calendar({ event: e }: { event: EventDetail }) {
  const [mins, set] = useState('60')
  const ok = Number.isInteger(+mins) && +mins >= 15 && +mins <= 1440
  const base = 'events/' + e.id + '/calendar'
  const q = '?duration_minutes=' + Number(mins)
  const google = useData<{ url: string }>(ok ? base + '/google/' + q : '')
  return (
    <div className="sheet">
      <strong>{e.title}</strong>
      <small>
        {date(e.starts_at)} МСК · {e.venue || 'Онлайн'}
      </small>
      {!e.ends_at && (
        <label>
          Конец неизвестен. Длительность в минутах
          <input
            type="number"
            min="15"
            max="1440"
            value={mins}
            onChange={(ev) => set(ev.target.value)}
          />
        </label>
      )}
      {ok ? (
        <>
          <a className="item" href={'/api/v1/' + base + '.ics' + q} download>
            Скачать .ics <Icon name="download" />
          </a>
          {google.data ? (
            <a href={google.data.url} target="_blank" rel="noreferrer">
              Открыть Google Calendar <Icon name="external" />
            </a>
          ) : (
            <Wait state={google} />
          )}
        </>
      ) : (
        <p>От 15 до 1440 минут.</p>
      )}
      <small>Подтвердите сохранение в календаре. При переносе обновите запись вручную.</small>
    </div>
  )
}
function Reminders({ event: e }: { event: EventDetail }) {
  const tasks = useList<Reminder>('reminders/')
  const refresh = tasks.refresh
  useEffect(() => {
    window.addEventListener('reminders-changed', refresh)
    return () => window.removeEventListener('reminders-changed', refresh)
  }, [refresh])
  const [kind, setKind] = useState('event')
  const [edit, change] = useState(0)
  const target = kind === 'deadline' ? e.registration_deadline || '' : e.starts_at
  const [preset, pick] = useState('1h')
  const [custom, input] = useState('')
  const a = useAction()
  const [note, say] = useState('')
  const now = useClock()
  const possible =
    (kind !== 'deadline' || (e.is_favorite && e.registration !== 'closed')) &&
    valid(preset, target, now) &&
    (preset !== 'custom' ||
      (Date.parse(custom + '+03:00') > now && Date.parse(custom + '+03:00') < Date.parse(target)))
  if (!tasks.data) return <Wait state={tasks} />
  return (
    <div className="sheet">
      <small>Личные напоминания · МСК</small>
      {tasks.data
        .filter((r) => r.event_id === e.id && r.state === 'pending')
        .map((r) => (
          <div className="stack" key={r.id}>
            <b>
              {r.kind === 'deadline' ? 'Дедлайн' : 'Начало'} · {date(r.scheduled_at)}
            </b>
            {r.needs_review && <small>Проверьте время после переноса</small>}
            <div className="switches">
              <button
                onClick={() => {
                  change(r.id)
                  pick(r.preset)
                  setKind(r.kind)
                  input(r.scheduled_at.slice(0, 16))
                  say('')
                }}
              >
                Изменить
              </button>
              <button
                onClick={() =>
                  a.run(async () => {
                    await write('reminders/' + r.id + '/', 'DELETE')
                    tasks.refresh()
                    change(0)
                    say('Напоминание отменено')
                  })
                }
              >
                Отменить
              </button>
            </div>
          </div>
        ))}
      <label>
        Напомнить про
        <select value={kind} disabled={!!edit} onChange={(ev) => setKind(ev.target.value)}>
          <option value="event">Начало</option>
          {e.registration_deadline && (
            <option
              value="deadline"
              disabled={
                !e.is_favorite ||
                e.registration === 'closed' ||
                Date.parse(e.registration_deadline) <= now
              }
            >
              Дедлайн{!e.is_favorite ? ' · добавьте в избранное' : ''}
            </option>
          )}
        </select>
      </label>
      <label>
        Когда
        <select value={preset} onChange={(ev) => pick(ev.target.value)}>
          {Object.entries(presets).map(([key, label]) => (
            <option key={key} value={key} disabled={!valid(key, target, now)}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {preset === 'custom' && (
        <label>
          Дата и время по Москве
          <input type="datetime-local" value={custom} onChange={(ev) => input(ev.target.value)} />
        </label>
      )}
      {!possible && (
        <small>Выберите будущее время до {kind === 'event' ? 'начала' : 'дедлайна'}.</small>
      )}
      <button
        className="solid"
        disabled={!possible || a.busy}
        onClick={() =>
          a.run(async () => {
            say('')
            const data = {
              preset,
              ...(preset === 'custom' ? { scheduled_at: custom + ':00+03:00' } : {}),
            }
            const r = await write<Reminder>(
              edit ? 'reminders/' + edit + '/' : 'reminders/',
              edit ? 'PATCH' : 'POST',
              edit ? data : { event_id: e.id, kind, ...data },
            )
            say('Сохранено · ' + date(r.scheduled_at) + ' МСК')
            change(0)
            tasks.refresh()
          })
        }
      >
        {edit ? 'Сохранить изменения' : 'Сохранить напоминание'}
      </button>
      {edit !== 0 && <button onClick={() => change(0)}>Не менять</button>}
      <p role="status">{note}</p>
      <ErrorLine message={a.error} />
      <small>
        Доставка зависит от разрешений бота. <a href="#profile/notices">Настроить уведомления</a>
      </small>
    </div>
  )
}
