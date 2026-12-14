import { useState } from 'react'
import { write } from './api/catalog'
import { useList, useData, useAction } from './useData'
import { Copy, ErrorLine, Wait, EventLink } from './Shared'
import { Check } from './Indicators'
import { feedback } from './motion.ts'
import { Participation } from './Participation'
import { Match } from './Discovery'
import { telegram } from './useData'
import { date } from './presentation'
import type { EventDetail } from './api/events'

type Collection = { id: number; name: string; event_ids: number[] }
function CollectionEvent({ id }: { id: number }) {
  const item = useData<EventDetail>('events/' + id + '/')
  return item.data ? <EventLink event={item.data} /> : <Wait state={item} />
}
export function Collections({ event, added }: { event?: EventDetail; added?: () => void }) {
  const [opened, load] = useState(false)
  const folders = useList<Collection>(opened ? 'collections/' : '')
  const a = useAction()
  const [expanded, set] = useState(0)
  const [name, rename] = useState('')
  function modify(path: string, method: string, data?: object) {
    a.run(async () => {
      await write('collections/' + path, method, data)
      if (method === 'PUT') added?.()
      if (method === 'POST') rename('')
      folders.refresh()
    })
  }
  return (
    <details className="space" onToggle={(e) => load(e.currentTarget.open)}>
      <summary>Коллекции</summary>
      <div className="stack">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            modify('', 'POST', { name: name.trim() })
          }}
        >
          <label>
            Новая коллекция
            <input maxLength={70} value={name} onChange={(e) => rename(e.target.value)} />
          </label>
          <button disabled={a.busy || !name.trim()}>Создать коллекцию</button>
        </form>
        {!folders.data ? (
          <Wait state={folders} />
        ) : (
          folders.data.map((c) => {
            const path = c.id + '/'
            const on = event && c.event_ids.includes(event.id)
            return event ? (
              <button
                key={c.id}
                disabled={a.busy}
                aria-pressed={on}
                onClick={() => modify(path + 'events/' + event.id + '/', on ? 'DELETE' : 'PUT')}
              >
                {on ? '✓ ' : ''}
                {c.name}
              </button>
            ) : (
              <div className="sheet" key={c.id}>
                <button
                  aria-expanded={expanded === c.id}
                  onClick={() => set(expanded === c.id ? 0 : c.id)}
                >
                  {c.name} · {c.event_ids.length}
                </button>
                {expanded === c.id && (
                  <>
                    {c.event_ids.map((id) => (
                      <CollectionEvent key={id} id={id} />
                    ))}
                    <form
                      className="stack"
                      onSubmit={(ev) => {
                        ev.preventDefault()
                        modify(path, 'PATCH', { name: new FormData(ev.currentTarget).get('title') })
                      }}
                    >
                      <label>
                        Название
                        <input required name="title" defaultValue={c.name} maxLength={70} />
                      </label>
                      <button disabled={a.busy}>Переименовать</button>
                    </form>
                    <button
                      disabled={a.busy}
                      onClick={() =>
                        confirm('Удалить коллекцию? События останутся в избранном.') &&
                        modify(path, 'DELETE')
                      }
                    >
                      Удалить коллекцию
                    </button>
                  </>
                )}
              </div>
            )
          })
        )}
        {event && <small>Добавление в коллекцию сохраняет событие в избранном.</small>}
        <ErrorLine message={a.error} />
      </div>
    </details>
  )
}
function Share({ id }: { id: number }) {
  const path = 'events/' + id + '/share/'
  const share = useData<{
    title: string
    starts_at: string
    venue: string | null
    url: string | null
  }>(path)
  const a = useAction()
  const [message, set] = useState('')
  if (!share.data) return <Wait state={share} />
  const s = share.data
  const link = s.url?.startsWith('https://t.me/')
    ? s.url
    : location.origin + location.pathname + '#event/' + id
  return (
    <div className="sheet">
      <strong>{s.title}</strong>
      <small>
        {date(s.starts_at)} МСК · {s.venue || 'Место не указано'}
      </small>
      {telegram()?.shareMessage && (
        <button
          disabled={a.busy}
          onClick={() =>
            a.run(async () => {
              const prepared = await write<{ id: string }>(path + 'prepare/', 'POST')
              telegram()?.shareMessage?.(prepared.id, (ok) =>
                set(ok ? 'Отправлено' : 'Отправка отменена'),
              )
            })
          }
        >
          Отправить в Telegram
        </button>
      )}
      {message && <p role="status">{message}</p>}
      <ErrorLine message={a.error} />
      <Copy url={link} />
    </div>
  )
}
type Revision = { id: number; old: Record<string, string>; new: Record<string, string> }
const fields: Record<string, string> = {
  starts_at: 'Начало',
  ends_at: 'Окончание',
  registration_deadline: 'Дедлайн',
  venue: 'Место',
  status: 'Статус',
}
function value(k: string, v: string) {
  if (!v) return 'Нет данных'
  if (k === 'status') return v === 'cancelled' ? 'Отменено' : 'Опубликовано'
  return k === 'venue' ? v : date(v)
}
export function EventTools({
  event: e,
  added,
  now,
}: {
  event: EventDetail
  added: () => void
  now: number
}) {
  const past = Date.parse(e.ends_at || e.starts_at) <= now
  const plans = useList<{ id: number }>('plans/')
  const history = useList<{ id: number }>(past ? 'activity/' : '')
  const changes = useList<Revision>('events/' + e.id + '/changes/')
  const a = useAction()
  const remaining = e.registration_deadline
    ? Math.ceil((Date.parse(e.registration_deadline) - now) / 60000)
    : 0
  function toggle(data: typeof plans, path: string, labels: string[]) {
    const on = data.data?.some((x) => x.id === e.id)
    if (!data.data) return data.error && path === 'plans' ? <Wait state={data} /> : null
    return (
      <button
        className={path === 'plans' && !on ? 'solid' : undefined}
        disabled={a.busy}
        onClick={() =>
          a.run(async () => {
            await write(path + '/' + e.id + '/', on ? 'DELETE' : 'PUT')
            feedback(on ? 'light' : 'success')
            data.refresh()
          })
        }
      >
        {on && path === 'plans' && <Check />}
        {labels[Number(on)]}
      </button>
    )
  }
  return (
    <div className="space">
      {remaining > 0 && e.registration !== 'closed' && e.status !== 'cancelled' && (
        <strong>
          До дедлайна · {Math.floor(remaining / 1440)} дн. {Math.floor(remaining / 60) % 24} ч.{' '}
          {remaining % 60} мин.
        </strong>
      )}
      {e.status === 'cancelled' && <strong>Событие отменено</strong>}
      {changes.data?.map((c) => (
        <div className="sheet" key={c.id}>
          <strong>Изменения</strong>
          {Object.keys(c.new).map((k) => (
            <p key={k}>
              {fields[k] || k} · {value(k, c.old[k])} → {value(k, c.new[k])}
            </p>
          ))}
        </div>
      ))}
      <Match id={e.id} />
      <div className="stack event-controls">
        {toggle(plans, 'plans', ['В мои планы', 'Убрать из планов'])}
        {past &&
          e.status !== 'cancelled' &&
          toggle(history, 'attendance', ['Отметить посещение', 'Снять отметку'])}
        <Participation id={e.id} event={e} share={<Share id={e.id} />} />
      </div>
      <ErrorLine message={a.error} />
      <Collections event={e} added={added} />
    </div>
  )
}
