import { Icon } from './Icon'
import { Panel } from './Panel'
import { useState, useCallback, useEffect } from 'react'
import { write } from './api/catalog'
import type { EventSummary as Event } from './api/events'
import { useList, useClock, useAction, type Team } from './useData'
import { EventLink, ErrorLine, Wait } from './Shared'
import { ask } from './ask'
import { finished } from './lifecycle'

export function ClearPast({
  events,
  now,
  refresh,
}: {
  events: Event[]
  now: number
  refresh: () => void
}) {
  const action = useAction()
  const past = events.filter((e) => finished(e, now))
  if (!past.length) return null
  return (
    <>
      <button
        disabled={action.busy}
        onClick={async () => {
          if (
            await ask(
              'Очистить прошедшие события?',
              'Из личных планов будет удалено событий: ' +
                past.length +
                '. Отметки посещения сохранятся.',
              'Очистить',
            )
          )
            action.run(async () => {
              try {
                for (const e of past) await write('plans/' + e.id + '/', 'DELETE')
              } finally {
                refresh()
              }
            })
        }}
      >
        Очистить прошедшие · {past.length}
      </button>
      <ErrorLine message={action.error} />
    </>
  )
}

type Source = { event: Event; teams: Team[]; personal: boolean }
type Plan = { event: Event; status: string }
const dayMs = 86400000
function day(time: number) {
  return new Date(time + 10800000).toISOString().slice(0, 10)
}
function dateLabel(key: string) {
  return new Date(key).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
function Calendar({ events, now }: { events: Event[]; now: number }) {
  const [selected, select] = useState('')
  const [offset, move] = useState(0)
  const today = day(now)
  const end = Date.parse(today) - offset * 7 * dayMs
  const last = end + (6 - ((new Date(end).getUTCDay() + 6) % 7)) * dayMs
  const days = Array.from({ length: 7 * 13 }, (_, i) => day(last - (90 - i) * dayMs))
  const byDay = new Map<string, Event[]>()
  const topics = new Map<string, number>()
  for (const event of events) {
    const key = day(Date.parse(event.starts_at))
    byDay.set(key, [...(byDay.get(key) || []), event])
    for (const t of event.tags) topics.set(t, (topics.get(t) || 0) + 1)
  }
  const popular = [...topics].sort((a, b) => b[1] - a[1])[0]
  return (
    <section className="sheet">
      <h2>Посещено · {events.length}</h2>
      <small>
        Активных дней · {byDay.size}
        {popular && '   /   Любимая тема · ' + popular[0]}
      </small>
      <div className="pair heat-controls">
        <button
          aria-label="Предыдущие 13 недель"
          onClick={() => {
            move(offset + 13)
            select('')
          }}
        >
          <Icon name="back" />
        </button>
        <small>
          {dateLabel(days[0]).replace(' г.', '')} — {dateLabel(days[90]).replace(' г.', '')}
        </small>
        <button
          aria-label="Следующие 13 недель"
          disabled={!offset}
          onClick={() => {
            move(offset - 13)
            select('')
          }}
        >
          <Icon name="next" />
        </button>
      </div>
      <div className="heat">
        {days.map((key) => {
          const count = byDay.get(key)?.length || 0
          const label = dateLabel(key) + ' · ' + count
          return (
            <button
              key={key}
              title={label}
              disabled={key > today}
              aria-label={label}
              aria-pressed={selected === key}
              data-count={Math.min(count, 3)}
              onClick={() => select(key === selected ? '' : key)}
            />
          )
        })}
      </div>
      <small>Столбец — неделя. Яркость показывает число посещений.</small>
      {selected && (
        <>
          <strong>
            {dateLabel(selected)} · {byDay.get(selected)?.length || 0}
          </strong>
          {byDay.get(selected)?.map((event) => (
            <EventLink key={event.id} event={event} />
          ))}
        </>
      )}
    </section>
  )
}

function TeamEvents({
  team,
  collect,
}: {
  team: Team
  collect: (id: number, events: Event[]) => void
}) {
  const plans = useList<Plan>('teams/' + team.id + '/plans/')
  useEffect(() => {
    if (plans.data)
      collect(
        team.id,
        plans.data.filter((p) => p.status === 'accepted').map((p) => p.event),
      )
  }, [plans.data, team.id, collect])
  return plans.data ? null : <Wait state={plans} />
}

// API 0.3.1 stores positive individual attendance only. Never infer another person's attendance.
export function Activity({ person }: { person: number }) {
  const now = useClock()
  const plans = useList<Event>('plans/')
  const history = useList<Event>('activity/')
  const teams = useList<Team>('teams/')
  const [sources, setSources] = useState<Record<number, Event[]>>({})
  const collect = useCallback(
    (id: number, events: Event[]) => setSources((s) => ({ ...s, [id]: events })),
    [],
  )
  const action = useAction()
  const [, refresh] = useState(0)
  const prefix = 'synapse.attendance.' + person + '.'
  const [showHistory, setHistory] = useState(false)
  const map = new Map<number, Source>()
  function add(e: Event, team?: Team, personal = false) {
    if (!finished(e, now)) return
    const old = map.get(e.id)
    const row = { event: e, teams: old?.teams || [], personal: !!old?.personal }
    if (team && !row.teams.some((t) => t.id === team.id)) row.teams = [...row.teams, team]
    if (personal) row.personal = true
    map.set(e.id, row)
  }
  if (!history.data) return <Wait state={history} />
  if (!plans.data) return <Wait state={plans} />
  if (!teams.data) return <Wait state={teams} />
  for (const e of plans.data) add(e, undefined, true)
  for (const t of teams.data) for (const e of sources[t.id] || []) add(e, t)
  const attended = new Set(history.data.map((e) => e.id))
  for (const e of history.data) add(e)
  const rows = [...map.values()].sort(
    (a, b) => Date.parse(b.event.starts_at) - Date.parse(a.event.starts_at),
  )
  function answer(e: Event, t?: Team) {
    if (!t && attended.has(e.id)) return 'yes'
    return localStorage.getItem(prefix + e.id + '.' + (t?.id ?? 'me'))
  }
  function pending({ event, teams }: Source) {
    return !answer(event) || teams.some((t) => t.my_role !== 'member' && !answer(event, t))
  }
  function buttons(e: Event, t?: Team) {
    const value = answer(e, t)
    return (
      <div className="stack" key={t?.id || 'me'}>
        <strong>{t ? 'Команда «' + t.name + '» участвовала?' : 'Вы участвовали?'}</strong>
        <div className="switches">
          {['yes', 'no'].map((v) => (
            <button
              key={v}
              disabled={action.busy}
              aria-pressed={value === v}
              onClick={() =>
                action.run(async () => {
                  const key = prefix + e.id + '.' + (t?.id ?? 'me')
                  const next = value === v ? null : v
                  if (!t && (value === 'yes' || next === 'yes')) {
                    await write('attendance/' + e.id + '/', next === 'yes' ? 'PUT' : 'DELETE')
                    history.refresh()
                  }
                  if (next && (t || next === 'no')) localStorage.setItem(key, next)
                  else localStorage.removeItem(key)
                  refresh((n) => n + 1)
                })
              }
            >
              {v === 'yes' ? 'Да' : 'Нет'}
            </button>
          ))}
        </div>
      </div>
    )
  }
  const visible = rows.filter((r) => showHistory !== pending(r))
  return (
    <>
      {teams.data.map((t) => (
        <TeamEvents key={t.id} team={t} collect={collect} />
      ))}
      <div className="switches">
        <button aria-pressed={!showHistory} onClick={() => setHistory(false)}>
          Без ответа · {rows.filter(pending).length}
        </button>
        <button aria-pressed={showHistory} onClick={() => setHistory(true)}>
          История
        </button>
      </div>
      {visible.length > 0 && (
        <Panel triggerClass="info-link" title="Как работают отметки" label="ⓘ Как работают отметки">
          <p>
            Личные посещения сохраняются в профиле. Ответ «Нет» и отметки команды видны только в
            этом браузере. Нажмите повторно, чтобы снять отметку.
          </p>
        </Panel>
      )}
      {!visible.length && teams.data.every((t) => sources[t.id]) && (
        <div className="empty-state">
          <strong>{showHistory ? 'История пока пуста' : 'Пока нечего подтверждать'}</strong>
          <p>
            {showHistory
              ? 'Здесь появятся события, на которые вы уже ответили.'
              : 'После завершения события из личных или согласованных командных планов здесь можно отметить посещение.'}
          </p>
          {!showHistory && <a href="#plans">Мои планы <Icon name="next" /></a>}
        </div>
      )}
      {visible.map(({ event: e, teams, personal }) => (
        <section className="sheet" key={e.id}>
          <EventLink event={e} />
          <small>
            {[personal ? 'Мои планы' : '', ...teams.map((t) => t.name)].filter(Boolean).join(' · ')}
          </small>
          {buttons(e)}
          {teams.filter((t) => t.my_role !== 'member').map((t) => buttons(e, t))}
        </section>
      ))}
      <Calendar now={now} events={history.data} />
    </>
  )
}
