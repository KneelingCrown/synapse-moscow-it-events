import { useEffect, useState } from 'react'
import { getEvents, type EventSummary } from './api/events'
import { formatPrice } from './price'
import styles from './App.module.css'

export default function App() {
  const [events, setEvents] = useState<EventSummary[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    getEvents().then(
      page => { if (active) setEvents(page.results) },
      () => { if (active) setFailed(true) },
    )
    return () => { active = false }
  }, [attempt])

  return (
    <main className={styles.panel}>
      <small>SYNAPSE · А1</small>
      <h1>Проверка клиента</h1>
      <p>Локальный пример API · без подключения к серверу</p>
      <div role="status">
        {failed ? (
          <button onClick={() => { setFailed(false); setAttempt(n => n + 1) }}>
            Ошибка загрузки. Повторить
          </button>
        ) : events === null ? 'Загрузка…' : events.length === 0 ? 'Нет событий' :
          events.map(event => (
            <p key={event.id}><strong>{event.title}</strong> · {formatPrice(event.price)}</p>
          ))}
      </div>
    </main>
  )
}
