import { Icon } from './Icon'
import { Panel } from './Panel'
import { LocationPicker } from './LocationPicker'
import styles from './App.module.css'
import { CatalogOptions } from './useFacets'
import { ChoiceGroup } from './ChoiceGroup'
import { useContext } from 'react'
import { dates, subscriptions, variants, levels } from './options'
import { changeFilter } from './api/filters'
import { ask } from './ask'
import { Meter } from './Indicators'
import { useEffect, useState } from 'react'
import { EventCard } from './EventCard'
import { quickQueries, stateOf } from './lifecycle'
import { request, write } from './api/catalog'
import { useAction, useData, useList, useClock } from './useData'
import { ErrorLine, Wait } from './Shared'
import type { EventSummary } from './api/events'
import { kind, format } from './presentation'
import { savedFilters, catalogParams } from './api/filters'
type Search = {
  id: number
  active: boolean
  name: string
  filters: Record<string, string | string[]>
}
function SaveSearch({ query, done }: { query: URLSearchParams; done?: () => void }) {
  const a = useAction()
  const [signature, set] = useState<string>()
  const saved = signature === query.toString()
  const edit = Number(query.get('edit'))
  const clean = catalogParams(query)
  const groups = quickQueries(clean)
  const split = groups.length > 1
  const max = split ? 59 : 70
  return (
    <form
      className="space"
      onSubmit={(ev) => {
        ev.preventDefault()
        const name = String(new FormData(ev.currentTarget).get('searchName')).trim()
        a.run(async () => {
          // A legacy saved search can hold just one quick date. Keep each subscription editable.
          const created: number[] = []
          try {
            for (const group of groups) {
              const suffix = split ? ' · ' + describe({ quick: group.get('quick')! }) : ''
              const entry = await write<Search>(
                'saved-searches/' + (edit ? edit + '/' : ''),
                edit ? 'PATCH' : 'POST',
                {
                  name: name + suffix,
                  filters: savedFilters(group),
                },
              )
              if (!edit) created.push(entry.id)
            }
          } catch (error) {
            const cleanup = await Promise.allSettled(
              created.map((id) => write('saved-searches/' + id + '/', 'DELETE')),
            )
            if (cleanup.some((x) => x.status === 'rejected'))
              throw new Error('Сохранена только часть поисков. Проверьте Радар.')
            throw error
          }
          set(query.toString())
          done?.()
        })
      }}
    >
      <label>
        Название поиска
        <input
          required
          pattern=".*\S.*"
          name="searchName"
          maxLength={max}
          defaultValue={query.get('name') || ''}
          onChange={() => set(undefined)}
          placeholder="Бесплатные митапы…"
        />
      </label>
      {split && (
        <small>
          {edit
            ? 'Для редактирования оставьте одну дату или завершите редактирование и создайте новые поиски.'
            : 'Радар сохранит отдельный поиск для каждой даты. При пересечении дат уведомления могут повторяться.'}
        </small>
      )}
      <button disabled={a.busy || saved || (!!edit && split)}>
        {edit
          ? 'Обновить поиск'
          : split
            ? 'Сохранить поиски · ' + groups.length
            : 'Сохранить в радар'}
      </button>
      {saved && <a href="#radar">Сохранено · Открыть радар</a>}
      <ErrorLine message={a.error} />
    </form>
  )
}
function describe(filters: Search['filters']) {
  const labels: Record<string, string> = {
    today: 'Сегодня',
    tomorrow: 'Завтра',
    weekend: 'Выходные',
    offline: 'Очно',
    online: 'Онлайн',
    hybrid: 'Гибрид',
    open: 'Регистрация открыта',
  }
  return (
    Object.entries(filters)
      .filter(([k]) => !['class_end', 'travel_minutes', 'sort'].includes(k))
      .flatMap(([key, value]) =>
        [value].flat().map((v) => (key === 'price_max' ? 'До ' + v + ' ₽' : labels[v] || v)),
      )
      .join(' · ') || 'Все события'
  )
}
type Update = (key: string, value: string, multi?: boolean) => void
export function FilterFields({
  query,
  update,
  extra = true,
  radar = false,
}: {
  query: URLSearchParams
  update: Update
  extra?: boolean
  radar?: boolean
}) {
  const available = useContext(CatalogOptions)
  function group(
    key: 'tag' | 'format' | 'level' | 'type' | 'registration' | 'metro',
    title: string,
    label: (v: string) => string = (v) => v,
  ) {
    const selected = query.getAll(key)
    if (key === 'metro')
      return (
        <LocationPicker
          clear={() => update(key, '')}
          title={title}
          live={available[key]}
          selected={selected}
          toggle={(v) => update(key, v, true)}
        />
      )
    const base = radar ? subscriptions[key] : []
    const values = variants(base, available[key], selected)
    return (
      <ChoiceGroup
        key={key}
        items={values}
        title={title}
        selected={selected}
        render={(v, on, disabled) => (
          <button
            key={v}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => update(key, v, true)}
          >
            {label(v)}
          </button>
        )}
      />
    )
  }
  return (
    <div className="filter-fields">
      {group('tag', 'Темы')}
      {group('format', 'Формат', format)}
      <div className={styles.dates}>
        {['date_from', 'date_to'].map((k, i) => (
          <label key={k}>
            {i ? 'По' : 'С'}
            <input
              type="date"
              name={k}
              min="2000-01-01"
              max="9998-12-31"
              value={query.get(k) || ''}
              onChange={(e) => update(k, e.target.value)}
            />
          </label>
        ))}
      </div>
      <label>
        Цена до, ₽{' '}
        <input
          type="number"
          min="0"
          max="1000000000"
          inputMode="numeric"
          value={query.get('price_max') ?? ''}
          onChange={(e) => update('price_max', e.target.value)}
          name="price"
        />
      </label>
      {extra && (
        <>
          {group('type', 'Тип события', (v) => (v === 'other' ? 'Другое' : kind(v)))}
          {group('level', 'Уровень', (v) => levels[v] || v)}
          {group('registration', 'Регистрация', (v) =>
            v === 'open' ? 'Открыта' : v === 'closed' ? 'Закрыта' : 'Неизвестно',
          )}
          {query.has('district') && (
            <button type="button" onClick={() => update('district', '')}>
              Убрать прежний фильтр · {query.getAll('district').join(', ')}
            </button>
          )}
          {group('metro', 'Метро')}
          <label>
            Начало от · МСК
            <input
              type="time"
              value={query.get('time_from') || ''}
              onChange={(e) => update('time_from', e.target.value)}
            />
          </label>
          {(radar || available.team || query.has('team_size')) && (
            <label>
              Участников в команде
              <input
                type="number"
                min={1}
                max={1000}
                value={query.get('team_size') || ''}
                onChange={(e) => update('team_size', e.target.value)}
              />
            </label>
          )}
          {available.loading && <small role="status">Проверяем параметры событий…</small>}
          {available.partial && (
            <small>Часть параметров недоступна. Выбранные фильтры сохранены.</small>
          )}
        </>
      )}
    </div>
  )
}
function Editor({
  initial,
  close,
  done,
}: {
  initial: URLSearchParams
  close: () => void
  done: () => void
}) {
  const { requestDetails } = useContext(CatalogOptions)
  useEffect(() => requestDetails(true), [requestDetails])
  const [query, set] = useState(initial)
  const update: Update = (key, value, multi) =>
    set(changeFilter(query.toString(), key, value, multi))
  return (
    <div className="space">
      <button onClick={close}><Icon name="back" /> К радару</button>
      <h1>{query.has('edit') ? 'Изменить радар' : 'Новый радар'}</h1>
      <small>Можно подписаться, даже если подходящих событий пока нет.</small>
      <label>
        Поиск по названию или теме
        <input
          maxLength={160}
          value={query.get('q') || ''}
          onChange={(e) => update('q', e.target.value)}
        />
      </label>
      <div className="switches">
        {dates.map(([v, l]) => (
          <button
            key={v}
            aria-pressed={query.has('quick', v)}
            onClick={() => update('quick', v, true)}
          >
            {l}
          </button>
        ))}
      </div>
      <FilterFields radar query={query} update={update} />
      <label>
        Сортировка
        <select value={query.get('sort') || ''} onChange={(e) => update('sort', e.target.value)}>
          <option value="">По дате</option>
          <option value="popularity">По популярности</option>
          <option value="scale">По масштабу</option>
          <option value="price">По цене</option>
          <option value="deadline">По дедлайну</option>
        </select>
      </label>
      <button
        onClick={() => {
          const empty = new URLSearchParams()
          for (const key of ['edit', 'name'])
            if (initial.has(key)) empty.set(key, initial.get(key)!)
          set(empty)
        }}
      >
        Сбросить фильтры
      </button>
      <SaveSearch query={query} done={done} />
    </div>
  )
}
export function Radar() {
  const [draft, setDraft] = useState<URLSearchParams>()
  function open(value?: URLSearchParams) {
    setDraft(value)
    window.scrollTo(0, 0)
  }

  const data = useList<Search>('saved-searches/')
  const a = useAction()
  if (draft)
    return (
      <Editor
        initial={draft}
        close={() => open()}
        done={() => {
          open()
          data.refresh()
          window.dispatchEvent(new CustomEvent('synapse-notice', { detail: 'Поиск сохранён' }))
        }}
      />
    )
  if (!data.data) return <Wait state={data} />
  return (
    <div className="space radar">
      <h1>Радар</h1>
      <section className="sheet scanner">
        <div className="sweep" aria-hidden="true">
          <i />
          <i />
        </div>
        <h2>
          {data.data.length
            ? 'Активных поисков · ' + data.data.filter((s) => s.active).length
            : 'Следите за интересными событиями'}
        </h2>
        <p>Настройте поиск один раз. Новые совпадения появятся в уведомлениях.</p>
        <button className="solid" onClick={() => open(new URLSearchParams())}>
          Создать радар
        </button>
      </section>
      {data.data.map((s) => {
        const params = new URLSearchParams({ edit: String(s.id), name: s.name })
        for (const [key, value] of Object.entries(s.filters))
          for (const v of [value].flat()) params.append(key, v)
        return (
          <div className="sheet" key={s.id}>
            <strong>{s.name}</strong>
            <small>
              {s.active ? '● Активен' : 'Приостановлен'} · {describe(s.filters)}
            </small>
            <button onClick={() => open(params)}>Изменить фильтры</button>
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
              onClick={async () => {
                if (await ask('Удалить поиск «' + s.name + '»?'))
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
    </div>
  )
}
const sections: Record<string, string> = {
  for_you: 'Для тебя',
  weekend: 'На выходных',
  registration_ending: 'Заканчивается регистрация',
}
export function Feed({ query }: { query: string }) {
  const now = useClock()
  const day = Math.floor((now + 10800000) / 86400000)
  type Group = { key: string; results: EventSummary[] }
  const [data, set] = useState<{ query?: string; data?: Group[]; error?: string }>({})
  const [revision, retry] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()

    Promise.all(
      quickQueries(new URLSearchParams(query)).map((q) =>
        request<{ sections: Group[] }>('feed/?' + q, { signal: ctrl.signal }),
      ),
    )
      .then((feeds) => {
        if (ctrl.signal.aborted) return
        set({
          query,
          data: Object.keys(sections).map((key) => {
            const all = feeds.flatMap((f) => f.sections.find((s) => s.key === key)?.results || [])
            return { key, results: [...new Map(all.map((e) => [e.id, e])).values()] }
          }),
        })
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) set({ query, error: e.message })
      })
    return () => ctrl.abort()
  }, [query, day, revision])
  if (data.query !== query || !data.data)
    return <Wait cards state={{ ...data, refresh: () => retry((x) => x + 1) }} />
  const visible = data.data
    .map((s) => ({ ...s, results: s.results.filter((e) => !stateOf(e, now)) }))
    .filter((s) => s.results.length)
  return (
    <div className="space">
      {!visible.length && <p>Совпадений нет. Измените фильтры или запрос.</p>}
      {visible.map((s) => (
        <section className="feed-section" key={s.key}>
          <h2>
            {sections[s.key]} · {s.results.length}
          </h2>
          <div className="stack">
            {s.results.map((e) => (
              <div key={e.id}>
                <EventCard now={now} event={e} />
                {s.key === 'for_you' && <Match id={e.id} />}
              </div>
            ))}
          </div>
        </section>
      ))}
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
    <Panel
      title="SYNAPSE Match"
      triggerClass="match-trigger"
      label={'SYNAPSE Match' + (v.score !== null ? ' · ' + v.score + '%' : '')}
    >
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
    </Panel>
  )
}
