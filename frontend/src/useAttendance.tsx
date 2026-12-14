import { useList, useAction } from './useData'
import type { EventSummary as Event } from './api/events'
import { write } from './api/catalog'
import { finished } from './lifecycle'
export function useAttendance(events: Event[], now: number) {
  const history = useList<Event>(events.some((e) => finished(e, now)) ? 'activity/' : '')
  const action = useAction()
  return {
    error: action.error || history.error || '',
    button(e: Event) {
      if (!finished(e, now) || !history.data) return null
      const on = history.data.some((item) => item.id === e.id)
      return (
        <button
          aria-pressed={on}
          disabled={action.busy}
          onClick={() =>
            action.run(async () => {
              await write('attendance/' + e.id + '/', on ? 'DELETE' : 'PUT')
              history.refresh()
            })
          }
        >
          {on ? '✓ Посетил · отменить' : 'Отметить посещение'}
        </button>
      )
    },
  }
}
