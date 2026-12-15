import { Icon } from './Icon'
import { Collections } from './Collections'
import { useState } from 'react'
import { write } from './api/catalog'
import { useList, useData, useAction } from './useData'
import { Copy, ErrorLine, Wait } from './Shared'
import { Check } from './Indicators'
import { feedback } from './motion.ts'
import { Participation } from './Participation'
import { Match } from './Discovery'
import { telegram } from './useData'
import { date } from './presentation'
import type { EventDetail } from './api/events'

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
        data-haptic-after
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
              {fields[k] || k} · {value(k, c.old[k])} <Icon name="next" /> {value(k, c.new[k])}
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
