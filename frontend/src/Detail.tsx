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

function safe(url?: string | null) {
  return url && /^https?:\/\//i.test(url) && URL.canParse(url) ? url : undefined
}
export function Cover({ event: e, compact = false }: { event: EventDetail; compact?: boolean }) {
  const [failed, setFailed] = useState<string>()
  if (failed !== e.cover_url && safe(e.cover_url))
    return (
      <img
        className={'event-cover ' + (compact ? styles.day : styles.art)}
        loading={compact ? 'lazy' : 'eager'}
        alt=""
        src={e.cover_url!}
        onError={() => setFailed(e.cover_url!)}
        width={compact ? 62 : 580}
        height={compact ? 64 : 160}
      />
    )
  if (compact)
    return (
      <div className={'event-cover ' + styles.day} aria-hidden="true">
        {(
          {
            Backend: 'BE',
            Frontend: 'FE',
            Security: 'SEC',
            DevOps: 'OPS',
            Product: 'PM',
            Mobile: 'APP',
            'UI/UX': 'UX',
          } as Record<string, string>
        )[e.tags[0]] ||
          e.tags[0]?.slice(0, 4) ||
          'IT'}
      </div>
    )
  return (
    <div className={'event-cover ' + styles.art} aria-hidden="true">
      <svg viewBox="0 0 350 130" preserveAspectRatio="xMidYMid slice">
        {Array.from({ length: 76 }, (_, j) => (
          <ellipse
            key={j}
            transform={`translate(${148 + j * 2.7} ${65 + 40 * Math.sin(j * 0.083 + e.id / 5)}) rotate(${j * 2.3 - 54})`}
            rx="75"
            ry="31"
            fill="none"
            stroke={j >= 37 && j <= 40 ? '#49edff' : '#e7e9f288'}
            strokeWidth={j >= 37 && j <= 40 ? 2 : 0.8}
          />
        ))}
      </svg>
      <b>{e.tags[0] || 'IT'}</b>
    </div>
  )
}
type Props = {
  preview?: EventDetail
  added: () => void
  id: number
  back: () => void
  save: (e: EventDetail) => Promise<boolean>
  busy: boolean
}
export default function Detail({ id, back, save, busy, added, preview }: Props) {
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
        ← Назад к списку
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
            <p role="status">Открываем событие…</p>
          </>
        )
      ) : (
        <>
          <Cover event={e} />
          <p className={styles.eyebrow}>
            {kind(e.type)} · {format(e.format)} · {formatPrice(e.price)}
          </p>
          <h1>{e.title}</h1>
          {e.organizer && <p>{e.organizer}</p>}
          <div className={styles.facts}>
            <b>{date(e.starts_at)} МСК</b>
            {e.ends_at && <div>До {date(e.ends_at)}</div>}
            <div>
              {[e.venue, e.metro && 'м. ' + e.metro].filter(Boolean).join(' · ') ||
                (e.format === 'online' ? 'Онлайн' : 'Место не указано')}
            </div>
            {safe(e.online_url) && (
              <a href={e.online_url!} target="_blank" rel="noreferrer">
                Онлайн-площадка ↗
              </a>
            )}
            <div>
              {closed
                ? 'Регистрация закрыта'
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
                  {e.registration === 'open' ? 'К организатору' : 'Уточнить у организатора'} ↗
                </a>
              ) : (
                <span>Ссылка для регистрации недоступна</span>
              ))}
            <button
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
                <a className="team-action" href={'#teams/' + id}>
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
                    {s.name} ↗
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
