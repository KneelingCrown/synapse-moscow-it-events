import { Meter } from './Indicators'
import { useState } from 'react'
import { write } from './api/catalog'
import { useAction, useData, useList } from './useData'
import { ErrorLine, EventLink, Wait } from './Shared'
import type { EventSummary } from './api/events'
import { kind } from './presentation'
import { savedFilters, catalogParams } from './api/filters'
type Search = {
  id: number
  active: boolean
  name: string
  filters: Record<string, string | string[]>
}
export function SaveSearch({ query }: { query: URLSearchParams }) {
  const a = useAction()
  const [signature, set] = useState<string>()
  const saved = signature === query.toString()
  const edit = Number(query.get('edit'))
  const clean = catalogParams(query)
  return (
    <form
      className="space"
      onSubmit={(ev) => {
        ev.preventDefault()
        const name = String(new FormData(ev.currentTarget).get('searchName')).trim()
        const filters = savedFilters(query)
        a.run(async () => {
          await write('saved-searches/' + (edit ? edit + '/' : ''), edit ? 'PATCH' : 'POST', {
            name,
            filters,
          })
          set(query.toString())
        })
      }}
    >
      <label>
        Название поиска
        <input
          required
          pattern=".*\S.*"
          name="searchName"
          maxLength={70}
          defaultValue={query.get('name') || ''}
          onChange={() => set(undefined)}
          placeholder="Митапы после пар…"
        />
      </label>
      <button disabled={a.busy || saved}>{edit ? 'Обновить поиск' : 'Сохранить в радар'}</button>
      {edit > 0 && <a href={location.pathname + '?' + clean}>Завершить редактирование</a>}
      {saved && <a href="#profile/radar">Сохранено · Открыть радар</a>}
      <ErrorLine message={a.error} />
    </form>
  )
}
export function Radar() {
  const data = useList<Search>('saved-searches/')
  const a = useAction()
  if (!data.data) return <Wait state={data} />
  return (
    <>
      <p>
        Новые совпадения появятся в уведомлениях. Чтобы добавить поиск, откройте фильтры каталога.
      </p>
      {data.data.map((s) => {
        const params = new URLSearchParams({ edit: String(s.id), name: s.name })
        for (const [key, value] of Object.entries(s.filters))
          for (const v of [value].flat()) params.append(key, v)
        return (
          <div className="sheet" key={s.id}>
            <strong>{s.name}</strong>
            <a href={'?' + params}>Открыть и изменить фильтры</a>
            <button
              disabled={a.busy}
              onClick={() =>
                a.run(async () => {
                  await write('saved-searches/' + s.id + '/', 'PATCH', { active: !s.active })
                  data.refresh()
                })
              }
            >
              {s.active ? 'Приостановить' : 'Возобновить'}
            </button>
            <button
              disabled={a.busy}
              onClick={() => {
                if (confirm('Удалить поиск «' + s.name + '»?'))
                  a.run(async () => {
                    await write('saved-searches/' + s.id + '/', 'DELETE')
                    data.refresh()
                  })
              }}
            >
              Удалить поиск
            </button>
          </div>
        )
      })}
      <ErrorLine message={a.error} />
    </>
  )
}
export function Extra({
  query: q,
  update,
  chip,
}: {
  query: URLSearchParams
  update: (key: string, value: string, multi?: boolean) => void
  chip: (key: string, value: string, label: string, multi: boolean) => React.ReactNode
}) {
  return (
    <div className="space">
      <p>Тип события</p>
      <div className="switches">
        {['conference', 'meetup', 'hackathon', 'webinar', 'workshop', 'forum', 'other'].map((v) =>
          chip('type', v, kind(v), true),
        )}
      </div>
      <p>Уровень</p>
      <div className="switches">
        {['junior', 'middle', 'senior'].map((v) => chip('level', v, v, true))}
      </div>
      <p>Регистрация</p>
      <div className="switches">
        {['open', 'closed', 'unknown'].map((v, i) =>
          chip('registration', v, ['Открыта', 'Закрыта', 'Неизвестно'][i], true),
        )}
      </div>
      <label>
        Начало от · МСК
        <input
          type="time"
          value={q.get('time_from') || ''}
          onChange={(e) => update('time_from', e.target.value)}
        />
      </label>
      <label>
        Участников в команде
        <input
          type="number"
          min={1}
          max={1000}
          value={q.get('team_size') || ''}
          onChange={(e) => update('team_size', e.target.value)}
        />
      </label>
      <label>
        Районы через запятую
        <input
          value={q.getAll('district').join(',')}
          onChange={(e) => update('district', e.target.value)}
        />
      </label>
      <strong>После пар</strong>
      {!q.has('date_from') && <small>Сначала выберите дату «С».</small>}
      <div className="columns">
        <label>
          Конец пар
          <input
            type="time"
            disabled={!q.has('date_from')}
            value={q.get('class_end') || ''}
            onChange={(e) => update('class_end', e.target.value)}
          />
        </label>
        <label>
          Дорога, мин
          <input
            type="number"
            min={0}
            max={720}
            disabled={!q.has('class_end')}
            value={q.get('travel_minutes') || ''}
            onChange={(e) => update('travel_minutes', e.target.value)}
          />
        </label>
      </div>
      <label>
        Метро
        <input
          placeholder="Станции через запятую"
          value={q.getAll('metro').join(',')}
          onChange={(e) => update('metro', e.target.value)}
        />
      </label>
    </div>
  )
}
const sections: Record<string, string> = {
  for_you: 'Для тебя',
  weekend: 'На выходных',
  registration_ending: 'Заканчивается регистрация',
}
export function Feed({ query }: { query: string }) {
  const data = useData<{ sections: { key: string; results: EventSummary[] }[] }>('feed/?' + query)
  if (!data.data) return <Wait state={data} />
  return (
    <div className="space">
      {data.data.sections.map((s) => (
        <details key={s.key} open={s.key === 'for_you'}>
          <summary>
            {sections[s.key]} · {s.results.length}
          </summary>
          <div className="stack">
            {s.results.map((e) => (
              <EventLink key={e.id} event={e} />
            ))}
          </div>
        </details>
      ))}
      {!data.data.sections.length && <p>Нет подходящих подборок.</p>}
    </div>
  )
}
const criteria: Record<string, string> = {
  interests: 'темы',
  level: 'уровень',
  goals: 'цели',
  time: 'время',
  budget: 'цена',
  format: 'формат',
}
export function Match({ id }: { id: number }) {
  const m = useData<{
    score: number | null
    matched: string[]
    missing: string[]
    unknown: string[]
    criteria_count: number
  }>('events/' + id + '/match/')
  if (!m.data) return <Wait state={m} />
  const v = m.data
  if (v.score === null && !v.matched.length && !v.missing.length) return null
  return (
    <details>
      <summary>
        SYNAPSE Match{v.score !== null && ' · ' + v.score + '%'}
      </summary>
      {v.score !== null && <Meter value={v.score} label="Совпадение предпочтений" />}
      {[v.matched, v.missing, v.unknown].map(
        (xs, i) =>
          xs.length > 0 && (
            <p key={i}>
              {['Совпали', 'Не совпали', 'Нет данных'][i]} — {xs.map((k) => criteria[k]).join(', ')}
            </p>
          ),
      )}
      <a href="#profile">Настроить предпочтения</a>
    </details>
  )
}
