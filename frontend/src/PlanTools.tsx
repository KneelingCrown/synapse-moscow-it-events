import { useState } from 'react'
import { list, write } from './api/catalog'
import { useAction } from './useData'
import type { Reminder } from './Participation'
import type { EventDetail } from './api/events'
import { calendar, documentText } from './exportPlans'
import { ErrorLine } from './Shared'
import { Panel } from './Panel'

function download(content: string, type: string, extension: string) {
  const a = document.createElement('a')
  const url = URL.createObjectURL(new Blob([content], { type: type + ';charset=utf-8' }))
  a.href = url
  a.download = 'SYNAPSE.' + extension
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

export function PlanTools({ events }: { events: EventDetail[] }) {
  const action = useAction()
  const [hours, setHours] = useState(1)
  const [note, say] = useState('')
  async function schedule() {
    say('')
    const existing = await list<Reminder>('reminders/')
    const scheduled = new Set(
      existing
        .filter((r) => r.kind === 'event' && ['pending', 'processing'].includes(r.state))
        .map((r) => r.event_id),
    )
    let count = 0
    const failed: string[] = []
    for (const e of events) {
      if (
        e.status === 'cancelled' ||
        Date.parse(e.starts_at) - hours * 3600000 <= Date.now() ||
        scheduled.has(e.id)
      )
        continue
      try {
        const r = await write<Reminder>('reminders/', 'POST', {
          event_id: e.id,
          kind: 'event',
          preset: hours === 24 ? 'day' : hours + 'h',
        })
        if (r.state === 'pending') count++
        else failed.push(e.title)
      } catch {
        failed.push(e.title)
      }
    }
    window.dispatchEvent(new Event('reminders-changed'))
    say(
      'Запланировано — ' +
        count +
        ' · Пропущено — ' +
        (events.length - count - failed.length) +
        (failed.length
          ? '. Не удалось сохранить для ' + failed.join(', ') + '. Повторите попытку.'
          : ''),
    )
  }
  return (
    <div className="switches">
      <Panel title="Экспорт планов" label="Экспортировать всё">
        <small>
          Все личные планы, включая прошедшие. Импорт выполняется вручную, без синхронизации.
        </small>
        <button onClick={() => download(calendar(events), 'text/calendar', 'ics')}>
          Для Google Календаря · .ics
        </button>
        <small>Если конец неизвестен, в календаре отводится час.</small>
        <button onClick={() => download(documentText(events), 'text/plain', 'txt')}>
          Для Google Документов · .txt
        </button>
      </Panel>
      <Panel title="Напомнить о планах" label="Напомнить обо всех">
        <label>
          До начала
          <select
            disabled={action.busy}
            value={hours}
            onChange={(e) => {
              say('')
              setHours(+e.target.value)
            }}
          >
            <option value="1">За час</option>
            <option value="3">За 3 часа</option>
            <option value="24">За сутки</option>
          </select>
        </label>
        <small>
          Пропустим отменённые события, прошедшее время и планы с напоминанием о начале. Доставка
          зависит от разрешений бота.
        </small>
        <button disabled={action.busy} onClick={() => action.run(schedule)}>
          {action.busy ? 'Сохраняем…' : 'Создать напоминания'}
        </button>
        <div role="status">{note}</div>
        <ErrorLine message={action.error} />
      </Panel>
    </div>
  )
}
