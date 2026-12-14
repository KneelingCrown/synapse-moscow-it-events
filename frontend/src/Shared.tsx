import { useState } from 'react'
import type { EventSummary } from './api/events'
import { date } from './presentation'
import { formatPrice } from './price'
export function Wait({ state }: { state: { error?: string; refresh: () => void } }) {
  return state.error ? (
    <div role="alert">
      {state.error} <button onClick={state.refresh}>Повторить</button>
    </div>
  ) : (
    <p role="status">Загрузка…</p>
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
export function EventLink({ event: e }: { event: EventSummary }) {
  return (
    <a className="item" href={'#event/' + e.id}>
      <strong>{e.title}</strong>
      <small>
        {date(e.starts_at)} · {formatPrice(e.price)}
      </small>
    </a>
  )
}
export function ErrorLine({ message }: { message: string }) {
  return message ? <p role="alert">{message}</p> : null
}
