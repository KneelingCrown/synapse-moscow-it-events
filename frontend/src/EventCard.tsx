import { useContext } from 'react'
import type { EventSummary } from './api/events'
import { date, format, kind } from './presentation'
import { formatPrice } from './price'
import { Cover } from './Cover'
import styles from './App.module.css'
import { stateOf } from './lifecycle'
import { OpenEvent } from './openEvent'
import { Favorites } from './favorites'
function bookmark(active: boolean) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill={active ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        d="M5 21V5q0-2 2-2h10q2 0 2 2v16l-7-5z"
      />
    </svg>
  )
}

export function EventCard({
  action,
  sort,
  event,
  now,
}: {
  sort?: string | null
  action?: React.ReactNode
  event: EventSummary
  now: number
}) {
  const { busy, change, flags } = useContext(Favorites)!
  const e = { ...event, is_favorite: flags[event.id] ?? event.is_favorite }
  const status = stateOf(e, now)
  const open = useContext(OpenEvent)
  return (
    <article data-state={status} className={e.is_large === true ? styles.hero : styles.row}>
      <a href={'#event/' + e.id} onClick={(ev) => open(ev, e)}>
        <Cover event={e} compact={e.is_large !== true} />
        <div className={styles.copy}>
          <div className={styles.line}>{date(e.starts_at)} МСК</div>
          <h2>{e.title}</h2>
          <div className={styles.muted}>
            {e.organizer} · {format(e.format)}
          </div>
          {sort === 'popularity' && e.plans_count != null && (
            <div className={styles.muted}>В планах у пользователей · {e.plans_count}</div>
          )}
          {sort === 'scale' && (
            <div className={styles.muted}>
              {e.expected_attendance == null
                ? 'Масштаб не указан'
                : 'Ожидается участников · ' + e.expected_attendance.toLocaleString('ru-RU')}
            </div>
          )}
          <div className={styles.bottom}>
            {status
              ? status
              : e.registration === 'closed'
                ? 'Приём закрыт'
                : e.registration_deadline
                  ? 'Регистрация до ' + date(e.registration_deadline)
                  : kind(e.type)}
            <b>{formatPrice(e.price, e.price_label)}</b>
          </div>
        </div>
      </a>
      <button
        data-haptic-after
        disabled={busy}
        aria-label={e.is_favorite ? 'Убрать из избранного' : 'В избранное'}
        aria-pressed={e.is_favorite}
        className={styles.bookmark}
        onClick={() => change(e)}
      >
        {bookmark(e.is_favorite)}
      </button>
      {action && <div className="visit">{action}</div>}
    </article>
  )
}
