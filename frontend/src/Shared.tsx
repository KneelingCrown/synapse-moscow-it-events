import { useState } from 'react'
import type { EventSummary } from './api/events'
import { endLabel } from './scheduleTime'
import { date } from './presentation'
import { formatPrice } from './price'

export function Loading({ label = 'Загрузка…' }: { label?: string }) {
  return (
    <span className="loading-signal" role="status">
      <span className="loading-label">{label}</span>
      <i />
      <i />
      <i />
    </span>
  )
}

export function LoadingCards() {
  return (
    <div className="loading-cards" aria-hidden="true">
      <i />
      <i />
      <i />
    </div>
  )
}

export function Wait({
  state,
  cards = false,
}: {
  state: { error?: string; refresh: () => void }
  cards?: boolean
}) {
  return state.error ? (
    <div role="alert">
      {state.error} <button onClick={state.refresh}>Повторить</button>
    </div>
  ) : (
    <>
      <Loading />
      {cards && <LoadingCards />}
    </>
  )
}
export function Copy({ url }: { url: string }) {
  const [label, set] = useState('Копировать ссылку')
  return (
    <div className="stack">
      <input readOnly aria-label="Ссылка" onFocus={(e) => e.target.select()} value={url} />
      <button
        aria-live="polite"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url)
            set('Скопировано')
          } catch {
            set('Выделите и скопируйте ссылку выше')
          }
        }}
      >
        {label}
      </button>
    </div>
  )
}
export function EventLink({ event: e, showEnd }: { event: EventSummary; showEnd?: boolean }) {
  return (
    <a className="item" href={'#event/' + e.id}>
      <strong>{e.title}</strong>
      <small>
        {date(e.starts_at)}{showEnd && endLabel(e.starts_at, e.ends_at)} · {formatPrice(e.price, e.price_label)}
      </small>
    </a>
  )
}
export function ErrorLine({ message }: { message: string }) {
  return message ? <p role="alert">{message}</p> : null
}
