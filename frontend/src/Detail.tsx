import { Icon } from './Icon'
import { Loading } from './Shared'
import { stateOf } from './lifecycle'
import { useSwipe } from './motion.ts'
import { useClock } from './useData'
import { EventTools } from './EventTools'
import { offline } from './api/client'
import { date, format, kind } from './presentation'
import styles from './App.module.css'
import { useEffect, useState } from 'react'
import type { EventDetail } from './api/events'
import { getEvent } from './api/client'
import { formatPrice } from './price'

import { safe } from './safeUrl'
import { Cover } from './Cover'
type Props = {
  teamId?: number
  preview?: EventDetail
  added: () => void
  id: number
  back: () => void
  save: (e: EventDetail) => Promise<boolean>
  busy: boolean
}
export default function Detail({ teamId, id, back, save, busy, added, preview }: Props) {
  const swipe = useSwipe(back, true)
  const [e, set] = useState<EventDetail>()
  const [failure, fail] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()
    getEvent(id, ctrl.signal)
      .then(set)
      .catch((err) => {
        if (!ctrl.signal.aborted) fail(err.message)
      })
    return () => ctrl.abort()
  }, [id, attempt])
  const now = useClock()
  const closed =
    (!!e && Date.parse(e.starts_at) <= now) ||
    (!!e?.registration_deadline && Date.parse(e.registration_deadline) <= now) ||
    e?.registration === 'closed' ||
    e?.status === 'cancelled'
  const link = safe(e?.registration_url)
  const team =
    e?.team_min && e.team_max
      ? e.team_min === e.team_max
        ? String(e.team_min)
        : e.team_min + '–' + e.team_max
      : e?.team_min
        ? 'От ' + e.team_min
        : e?.team_max
          ? 'До ' + e.team_max
          : ''
  return (
    <div className="event-page" {...swipe}>
      <button onClick={back} className={styles.back}>
        <Icon name="back" /> Назад к списку
      </button>
      {!e ? (
        failure ? (
          <div role="alert">
            {failure}{' '}
            <button
              onClick={() => {
                fail('')
                retry(attempt + 1)
              }}
            >
              Повторить
            </button>
          </div>
        ) : (
          <>
            {preview && <Cover event={preview} />}
            <Loading label="Открываем событие…" />
          </>
        )
      ) : (
        <>
          <Cover event={e} />
          <p className={styles.eyebrow}>
            {kind(e.type)} · {format(e.format)} · {formatPrice(e.price, e.price_label)}
          </p>
          <h1>{e.title}</h1>
          {e.organizer && <p>{e.organizer}</p>}
          <div className={styles.facts}>
            <b>{date(e.starts_at)} МСК</b>
            {e.price_details && <div>{e.price_details}</div>}
            {e.plans_count != null && <div>В планах у пользователей · {e.plans_count}</div>}
            {e.expected_attendance != null && (
              <div>Ожидается участников · {e.expected_attendance.toLocaleString('ru-RU')}</div>
            )}
            {e.ends_at && <div>До {date(e.ends_at)}</div>}
            <div>
              {[e.venue, e.metro && 'м. ' + e.metro].filter(Boolean).join(' · ') ||
                (e.format === 'online' ? 'Онлайн' : 'Место не указано')}
            </div>
            {safe(e.online_url) && (
              <a href={e.online_url!} target="_blank" rel="noreferrer">
                Онлайн-площадка <Icon name="external" />
              </a>
            )}
            <div>
              {closed
                ? stateOf(e, now)
                : e.registration_deadline
                  ? 'Регистрация до ' + date(e.registration_deadline)
                  : e.registration === 'open'
                    ? 'Регистрация открыта'
                    : 'Статус регистрации неизвестен'}
            </div>
          </div>
          <div className={styles.actions}>
            {!closed &&
              (link ? (
                <a className={styles.primary} href={link} target="_blank" rel="noreferrer">
                  {e.registration === 'open' ? 'К организатору' : 'Уточнить у организатора'} <Icon name="external" />
                </a>
              ) : (
                <span>Ссылка для регистрации недоступна</span>
              ))}
            <button
              data-haptic-after
              disabled={busy}
              onClick={async () => {
                if (await save(e)) set({ ...e, is_favorite: !e.is_favorite })
              }}
            >
              {e.is_favorite ? 'Убрать из избранного' : 'В избранное'}
            </button>
          </div>
          {!offline && (
            <>
              {!closed && (
                <a
                  className="team-action"
                  href={teamId ? '#team/' + teamId + '/' + id : '#teams/' + id}
                >
                  Предложить команде
                </a>
              )}
              <EventTools
                now={now}
                event={e}
                added={() => {
                  set({ ...e, is_favorite: true })
                  added()
                }}
              />
            </>
          )}
          {(e.description || e.tags.length > 0) && <h2>О событии</h2>}
          {e.description && <p>{e.description}</p>}
          {!!e.tags.length && <p>{e.tags.join(' · ')}</p>}
          {(team || e.requirements || !!e.required_skills?.length) && <h2>Участие</h2>}
          {team && <p>Размер команды · {team}</p>}
          {!!e.required_skills?.length && <p>Навыки · {e.required_skills.join(', ')}</p>}
          {e.requirements && <p>{e.requirements}</p>}
          {!!e.sources?.length && <h2>Источники</h2>}
          {e.sources?.map((s, i) => (
            <p key={i}>
              {safe(s.url) ? (
                <a href={s.url} target="_blank" rel="noreferrer">
                  {s.name} <Icon name="external" />
                </a>
              ) : (
                s.name
              )}
            </p>
          ))}
          {e.verified_at && <p className={styles.muted}>Проверено {date(e.verified_at)} МСК</p>}
        </>
      )}
    </div>
  )
}
