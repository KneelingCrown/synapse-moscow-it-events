import { Icon } from './Icon'
import { canRemindDeadline, upcomingReminders, validReminderTime, type Reminder } from './reminders'
import { ask } from './ask'
import { CatalogOptions } from './useFacets'
import { useContext, useEffect, useState, type ReactNode } from 'react'
import { write } from './api/catalog'
import type { EventDetail } from './api/events'
import { date } from './presentation'
import { useAction, useClock, useData, useList } from './useData'
import { Wait, ErrorLine } from './Shared'

const presets: Record<string, string> = {
  week: 'За неделю',
  day: 'За сутки',
  morning: 'В 09:00 МСК',
  '3h': 'За 3 часа',
  '1h': 'За час',
  custom: 'Выбрать время',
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
  const [editing, setEditing] = useState<number>()
  const [adding, setAdding] = useState(false)
  const refresh = tasks.refresh
  useEffect(() => {
    window.addEventListener('reminders-changed', refresh)
    return () => window.removeEventListener('reminders-changed', refresh)
  }, [refresh])
  if (!tasks.data) return <Wait state={tasks} />
  const pending = tasks.data.filter((r) => r.event_id === e.id && r.state === 'pending')
  const current = pending.find((r) => r.id === editing)
  return (
    <div className="sheet">
      <small>Личные напоминания · МСК</small>
      {pending.map((r) => (
        <ReminderRow key={r.id} item={r} event={e} refresh={refresh}
          editing={editing === r.id} onEdit={(id) => {
            setAdding(false)
            setEditing(id)
          }} />
      ))}
      {!current && (!pending.length || adding ? (
        <ReminderForm event={e} refresh={refresh} close={adding ? () => setAdding(false) : undefined} />
      ) : (
        <button onClick={() => setAdding(true)}>Добавить ещё одно напоминание</button>
      ))}
      <small>
        Доставка зависит от разрешений бота. <a href="#profile/notices">Настроить уведомления</a>
      </small>
    </div>
  )
}

export function ScheduledReminders() {
  const tasks = useList<Reminder>('reminders/', 30000)
  const [editing, setEditing] = useState<number>()
  const { events } = useContext(CatalogOptions)
  const now = useClock()
  const pending = tasks.data && upcomingReminders(tasks.data, now)
  return (
    <section className="stack notice-group">
      <h2>Запланировано{pending?.length ? ' · ' + pending.length : ''}</h2>
      {!pending ? (
        <Wait state={tasks} />
      ) : pending.length ? (
        pending.map((item) => (
          <div className="sheet" key={item.id}>
            <ReminderRow item={item} event={events.find((e) => e.id === item.event_id)}
              refresh={tasks.refresh} editing={editing === item.id} onEdit={setEditing} showTitle />
          </div>
        ))
      ) : (
        <small>Будущих напоминаний нет. Их можно добавить в карточке события или в планах.</small>
      )}
    </section>
  )
}

function ReminderRow({ item, event, refresh, showTitle, editing, onEdit }: {
  editing: boolean
  onEdit: (id?: number) => void
  item: Reminder
  event?: EventDetail
  refresh: () => void
  showTitle?: boolean
}) {
  const detail = useData<EventDetail>(event ? '' : 'events/' + item.event_id + '/')
  const e = event || detail.data
  const action = useAction()
  return (
    <div className="stack reminder-row">
      {showTitle && (e ? (
        <a href={'#event/' + item.event_id}><strong>{e.title}</strong></a>
      ) : <Wait state={detail} />)}
      <span>
        {item.kind === 'deadline' ? 'О конце регистрации' : 'О начале события'}
        <br />
        {date(item.scheduled_at)} МСК
      </span>
      {item.needs_review && <small>Проверьте время после переноса</small>}
      {editing && e ? (
        <ReminderForm event={e} item={item} refresh={refresh} close={() => onEdit()} />
      ) : (
        <div className="switches">
          <button disabled={!e || action.busy} onClick={() => onEdit(item.id)}>Изменить</button>
          <button disabled={action.busy} onClick={async () => {
            if (await ask('Отменить напоминание?', date(item.scheduled_at) + ' МСК', 'Отменить напоминание'))
              action.run(async () => {
                await write('reminders/' + item.id + '/', 'DELETE')
                refresh()
              })
          }}>Отменить</button>
        </div>
      )}
      <ErrorLine message={action.error} />
    </div>
  )
}

function ReminderForm({ event: e, item, refresh, close }: {
  event: EventDetail
  item?: Reminder
  refresh: () => void
  close?: () => void
}) {
  const now = useClock()
  const canDeadline = canRemindDeadline(e, now)
  const [selected, setKind] = useState('event')
  const kind = item?.kind ?? (canDeadline ? selected : 'event')
  const target = kind === 'deadline' ? e.registration_deadline || '' : e.starts_at
  const [preset, pick] = useState(item?.preset || '1h')
  const [custom, input] = useState(item?.scheduled_at.slice(0, 16) || '')
  const a = useAction()
  const possible =
    validReminderTime(preset, target, now) &&
    (preset !== 'custom' ||
      (Date.parse(custom + '+03:00') > now && Date.parse(custom + '+03:00') < Date.parse(target)))
  return (
    <div className="stack reminder-form">
      {!item && canDeadline && (
        <label>
          Напомнить про
          <select value={kind} onChange={(ev) => setKind(ev.target.value)}>
            <option value="event">Начало события</option>
            <option value="deadline">Конец регистрации</option>
          </select>
        </label>
      )}
      <label>
        {item || canDeadline ? 'Когда' : 'Когда напомнить о начале'}
        <select value={preset} onChange={(ev) => pick(ev.target.value)}>
          {Object.entries(presets).map(([key, label]) => (
            <option key={key} value={key} disabled={!validReminderTime(key, target, now)}>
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
            const data = {
              preset,
              ...(preset === 'custom' ? { scheduled_at: custom + ':00+03:00' } : {}),
            }
            const r = await write<Reminder>(
              item ? 'reminders/' + item.id + '/' : 'reminders/',
              item ? 'PATCH' : 'POST',
              item ? data : { event_id: e.id, kind, ...data },
            )
            const message = 'Сохранено · ' + date(r.scheduled_at) + ' МСК'
            window.dispatchEvent(new CustomEvent('synapse-notice', { detail: message }))
            refresh()
            close?.()
          })
        }
      >
        {item ? 'Сохранить изменения' : 'Сохранить напоминание'}
      </button>
      {close && <button onClick={close}>{item ? 'Не менять' : 'Отмена'}</button>}
      <ErrorLine message={a.error} />
    </div>
  )
}
