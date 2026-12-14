import { catalogParams, changeFilter } from './api/filters'
import { Collections } from './EventTools'
import { Extra, Feed, SaveSearch } from './Discovery'
import { feedback, transition } from './motion.ts'
import { Workspace, Navigation } from './Workspace'
import { launchPath } from './useData'
import { nextPage } from './api/catalog'
import styles from './App.module.css'
import { useState, useEffect, useCallback } from 'react'
import {
  getEvents,
  getFavorites,
  startSession,
  demo,
  offline,
  setFavorite,
  type CatalogPage,
} from './api/client'
import type { EventSummary } from './api/events'
import { date, format, kind } from './presentation'
import Detail, { Cover } from './Detail'
import { formatPrice } from './price'

const workspaceRoute = () =>
  /^#(team|teams|proposal|profile|plans|invite|friend)(\/|$)/.test(location.hash)
    ? location.hash.slice(1)
    : ''

const dates = [
  ['today', 'Сегодня'],
  ['tomorrow', 'Завтра'],
  ['weekend', 'Выходные'],
]
const formats = [
  ['offline', 'Офлайн'],
  ['online', 'Онлайн'],
  ['hybrid', 'Гибрид'],
]
const users = { gor: 'Гор', vanya: 'Ваня', valeriy: 'Валерий' }
type User = keyof typeof users
const errorText = (e: unknown) =>
  e instanceof Error && !(e instanceof TypeError)
    ? e.message
    : 'Сервер недоступен. Проверьте соединение.'
const readId = () => Number(location.hash.match(/^#event\/(\d+)$/)?.[1]) || 0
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
export default function App() {
  const [light, theme] = useState(() => localStorage.synapseTheme === 'white')
  const [route, routeTo] = useState(workspaceRoute)
  const [id, open] = useState(readId)
  const [query, setQuery] = useState(() => {
    const params = new URLSearchParams(location.search)
    for (const key of [...params.keys()]) if (key.startsWith('tgWebApp')) params.delete(key)
    return params
  })
  const [feed, showFeed] = useState(false)
  const [fav, tab] = useState(false)
  const [page, setPage] = useState<CatalogPage>()
  const [sorts, setSorts] = useState({ popularity: false, scale: false })
  const [err, fail] = useState('')
  const [notice, say] = useState('')
  const [busy, lock] = useState(false)
  const [retry, reload] = useState(0)
  const [user, setUser] = useState<User | undefined>(() =>
    demo
      ? Object.hasOwn(users, localStorage.synapseDemoUser)
        ? localStorage.synapseDemoUser
        : 'gor'
      : undefined,
  )
  const [ready, connected] = useState(false)
  const [authTry, reconnect] = useState(0)
  const [savedPage, paginate] = useState(1)
  const [q, setSearch] = useState(query.get('q') || '')

  const api = query.toString()
  const searchParams = catalogParams(query).toString()
  useEffect(() => {
    let alive = true
    Promise.resolve()
      .then(() => (alive ? startSession(user) : undefined))
      .then((param) => {
        if (!alive) return
        const dest = param && launchPath(param)
        if (dest) {
          history.replaceState(null, '', location.pathname + location.search + dest)
          open(readId())
          routeTo(workspaceRoute())
        }
        connected(true)
      })
      .catch((e) => {
        if (alive) fail(errorText(e))
      })
    return () => {
      alive = false
    }
  }, [user, authTry])
  useEffect(() => {
    if (!ready) return
    const ctrl = new AbortController()
    const task = fav
      ? getFavorites(savedPage, ctrl.signal)
      : getEvents(new URLSearchParams(searchParams), ctrl.signal)
    task
      .then((data) => {
        if (ctrl.signal.aborted) return
        setPage(data)
        if (!fav && data.results.length) {
          setSorts({
            popularity: data.results.some((e) => 'plans_count' in e),
            scale: data.results.some((e) => 'expected_attendance' in e),
          })
        }
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) fail(errorText(e))
      })
    return () => ctrl.abort()
  }, [ready, searchParams, fav, retry, savedPage])
  useEffect(() => {
    history.scrollRestoration = 'manual'
    function navigate() {
      const target = readId()
      if (!workspaceRoute() && !target && err) {
        fail('')
        reload((n) => n + 1)
      }
      if (location.hash === '#catalog') {
        if (fav) {
          tab(false)
          setPage(undefined)
          fail('')
        }
        showFeed(false)
      }
      if (target && !history.state?.detail && (route || feed || fav))
        history.replaceState({ fromSection: true }, '')
      const nextRoute = workspaceRoute()
      const top = target ? 0 : history.state?.top || 0
      const move = () => {
        open(target)
        routeTo(nextRoute)
        say('')
      }
      if (id && !target && !nextRoute && history.state?.top !== undefined) {
        transition(move, id, undefined, top)
      } else {
        move()
        requestAnimationFrame(() => window.scrollTo(0, top))
      }
    }
    window.addEventListener('popstate', navigate)
    return () => window.removeEventListener('popstate', navigate)
  }, [route, feed, fav, err, id])
  const update = useCallback(
    (key: string, value: string, multi = false) => {
      const params = changeFilter(api, key, value, multi)
      if (params.toString() !== api) {
        fail('')
        say('')
        if (catalogParams(params).toString() !== searchParams) setPage(undefined)
        setQuery(params)
        history.replaceState(null, '', location.pathname + '?' + params)
      }
    },
    [api, searchParams],
  )
  useEffect(() => {
    if (route || fav || id || q.trim() === (query.get('q') || '')) return
    const t = setTimeout(() => update('q', q.trim()), 220)
    return () => clearTimeout(t)
  }, [q, update, query, fav, id, route])
  const activeFilters = [...query.keys()].filter(
    (key) => !['sort', 'page', 'q', 'edit', 'name'].includes(key),
  ).length
  function resetOptions() {
    const params = new URLSearchParams()
    for (const k of ['edit', 'name']) if (query.has(k)) params.set(k, query.get(k)!)
    if (q.trim()) params.set('q', q.trim())
    if (params.toString() === api) return
    fail('')
    say('')
    setQuery(params)
    if (catalogParams(params).toString() !== searchParams) setPage(undefined)
    history.replaceState(null, '', location.pathname + (params.size ? '?' + params : ''))
  }
  async function save(e: EventSummary) {
    if (busy) return false
    lock(true)
    say('')
    try {
      const result = await setFavorite(e.id, !e.is_favorite)
      if (fav) {
        if (!result.is_favorite && page?.results.length === 1 && savedPage > 1)
          paginate(savedPage - 1)
        else reload((n) => n + 1)
      } else
        setPage(
          (p) =>
            p && {
              ...p,
              results: p.results.map((x) =>
                x.id === e.id ? { ...x, is_favorite: result.is_favorite } : x,
              ),
            },
        )
      feedback()
      say(result.is_favorite ? 'Добавлено в избранное' : 'Убрано из избранного')

      return true
    } catch (error) {
      say(errorText(error))
      return false
    } finally {
      lock(false)
    }
  }
  function chip(key: string, value: string, label: string, multi = false) {
    const on = query.has(key, value)
    return (
      <button
        key={value}
        aria-pressed={on}
        onClick={() => update(key, on && !multi ? '' : value, multi)}
      >
        {on ? '✓ ' : ''}
        {label}
      </button>
    )
  }
  function go(showFav: boolean) {
    if (showFav !== fav) {
      tab(showFav)
      setPage(undefined)
      paginate(1)
      fail('')
      say('')
    }
    window.scrollTo(0, 0)
  }
  const num = fav ? savedPage : Number(query.get('page') || 1)
  function goPage(n: number) {
    if (fav) {
      fail('')
      setPage(undefined)
      paginate(n)
    } else update('page', String(n))
    window.scrollTo(0, 0)
  }
  function section(i: number) {
    if (i > 1) {
      location.hash = i === 2 ? 'teams' : 'plans'
      return
    }
    if (route) {
      history.pushState(null, '', location.pathname + location.search)
      routeTo('')
      fail('')
      reload((n) => n + 1)
    }
    go(i === 1)
  }
  const sectionIndex = route
    ? route === 'plans'
      ? 3
      : route.startsWith('profile') || route.startsWith('friend/')
        ? -1
        : 2
    : Number(fav)
  const listing = page?.results || []
  return (
    <div className={light ? styles.shell + ' ' + styles.light : styles.shell}>
      <div
        className={styles.launch}
        aria-hidden="true"
        onPointerDown={(event) => { event.currentTarget.style.display = 'none' }}
      >
        <svg width="78" height="66" viewBox="0 0 26 22" fill="currentColor">
          <path d="M6 1h19l-5 6H1z" />
          <path d="M6 8h14l5 6H11z" />
          <path d="M5 15h20l-5 6H0z" />
        </svg>
        <strong>SYNAPSE</strong>
      </div>
      <a
        className={styles.skip}
        href="#content"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('content')?.focus()
        }}
      >
        К содержанию
      </a>
      <header>
        <strong>
          <svg width="24" height="20" viewBox="0 0 26 22" aria-hidden="true">
            <path fill="currentColor" d="M6 1h19l-5 6H1zm0 7h14l5 6H11zM5 15h20l-5 6H0z" />
          </svg>
          SYNAPSE
        </strong>
        {demo ? (
          <select
            aria-label="Демо-пользователь"
            disabled={!!id || busy || (!ready && !err)}
            value={user}
            onChange={(e) => {
              const next = e.target.value as User
              localStorage.synapseDemoUser = next
              setUser(next)
              connected(false)
              fail('')
              setPage(undefined)
              say('')
              paginate(1)
            }}
          >
            {Object.entries(users).map(([key, name]) => (
              <option key={key} value={key}>
                Демо · {name}
              </option>
            ))}
          </select>
        ) : offline ? (
          <span className={styles.muted}>Демо</span>
        ) : null}
        {!offline && ready && (
          <a className="account" href="#profile" aria-label="Профиль">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="1.7"
              fill="none"
            >
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21a8 7 0 0 1 16 0" />
            </svg>
          </a>
        )}
        <button
          aria-label="Сменить тему"
          className={styles.theme}
          onClick={(event) => {
            const next = localStorage.synapseTheme !== 'white'
            localStorage.synapseTheme = next ? 'white' : 'amoled'
            transition(() => theme(next), 'theme', event.currentTarget)
          }}
        >
          {light ? '☾' : '☼'}
        </button>
      </header>
      <main id="content" tabIndex={-1}>
        {err && (!ready || (!route && !id)) && (
          <p role="alert">
            {err}{' '}
            <button
              onClick={() => {
                fail('')
                if (ready) reload(retry + 1)
                else reconnect(authTry + 1)
              }}
            >
              Повторить
            </button>
          </p>
        )}
        {notice && (
          <div className={styles.toast} role="status" onAnimationEnd={() => say('')}>
            {notice}
          </div>
        )}
        {!ready && !err && <p role="status">Подключение…</p>}
        {!offline && ready && route && <Workspace key={route} route={route} />}
        <div hidden={!!id || !ready || (!!route && !offline)}>
          <h1>{fav ? 'Избранное' : 'События Москвы'}</h1>
          {fav && !offline && !id && !route && <Collections />}
          {!fav && (
            <>
              <input
                className={styles.search}
                type="search"
                name="search"
                autoComplete="off"
                maxLength={160}
                aria-label="Поиск по названию или теме"
                placeholder="Название или тема, например AI…"
                value={q}
                onChange={(e) => setSearch(e.target.value)}
              />
              <div className={styles.chips + ' ' + styles.quick}>
                {dates.map(([v, l]) => chip('quick', v, l))}
                {chip('price_max', '0', 'Бесплатно')}
                {chip('format', 'offline', 'Офлайн', true)}
              </div>
              <details className="catalog-filters" open={query.has('edit') || undefined}>
                <summary>
                  Фильтры
                  {activeFilters > 0 && <span className={styles.counter}>{activeFilters}</span>}
                  <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
                    <path
                      d="m5 8 5 5 5-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </summary>
                <p>Тема</p>
                <div className={styles.chips}>
                  {[
                    'AI',
                    'ML',
                    'Frontend',
                    'Backend',
                    'UI/UX',
                    'QA',
                    'Data',
                    'DevOps',
                    'Security',
                    'Mobile',
                    'Product',
                  ].map((tag) => chip('tag', tag, tag, true))}
                </div>
                <p>Формат</p>
                <div className={styles.chips}>
                  {formats.map(([v, l]) => chip('format', v, l, true))}
                </div>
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
                {!offline && <Extra query={query} update={update} chip={chip} />}
                <button
                  className={styles.reset}
                  disabled={!activeFilters && !query.has('sort')}
                  onClick={resetOptions}
                >
                  Сбросить фильтры
                </button>
                {!offline && <SaveSearch key={query.get('edit')} query={query} />}
              </details>
              {!offline && (
                <div className="switches catalogModes">
                  {['Все события', 'Подборки'].map((label, i) => (
                    <button key={label} aria-pressed={feed === !!i} onClick={() => showFeed(!!i)}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          {feed && !fav && !route && !id && ready ? (
            <Feed key={(user || '') + retry} query={searchParams} />
          ) : (
            <>
              <div className={styles.tools}>
                <span role="status">
                  {page ? 'Найдено · ' + page.count : err ? '' : 'Загрузка…'}
                </span>
                {!fav && (
                  <select
                    aria-label="Сортировка"
                    value={query.get('sort') || ''}
                    onChange={(e) => update('sort', e.target.value)}
                  >
                    <option value="">По дате</option>
                    {(sorts.popularity || query.get('sort') === 'popularity') && (
                      <option value="popularity">По популярности</option>
                    )}
                    {(sorts.scale || query.get('sort') === 'scale') && (
                      <option value="scale">По масштабу</option>
                    )}
                    <option value="price">По цене</option>
                    <option value="deadline">По дедлайну</option>
                  </select>
                )}
              </div>
              {!page && !err && ready && (
                <div className="loading-cards" aria-hidden="true"><i /><i /><i /></div>
              )}
              {page && !listing.length && (
                <div className={styles.facts}>
                  {fav
                    ? 'Здесь появятся сохранённые события.'
                    : 'Совпадений нет. Измените фильтры или запрос.'}
                </div>
              )}
              {listing.map((e) => (
                <article key={e.id} className={e.is_large === true ? styles.hero : styles.row}>
                  <a
                    href={'#event/' + e.id}
                    onClick={(ev) => {
                      if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return
                      ev.preventDefault()
                      history.replaceState({ top: window.scrollY }, '')
                      history.pushState({ detail: true }, '', '#event/' + e.id)
                      transition(() => {
                        open(e.id)
                        say('')
                      }, e.id)
                    }}
                  >
                    <Cover event={e} compact={e.is_large !== true} />
                    <div className={styles.copy}>
                      <div className={styles.line}>{date(e.starts_at)} МСК</div>
                      <h2>{e.title}</h2>
                      <div className={styles.muted}>
                        {e.organizer} · {format(e.format)}
                      </div>
                      <div className={styles.bottom}>
                        {e.registration === 'closed'
                          ? 'Приём закрыт'
                          : e.registration_deadline
                            ? 'Регистрация до ' + date(e.registration_deadline)
                            : kind(e.type)}
                        <b>{formatPrice(e.price)}</b>
                      </div>
                    </div>
                  </a>
                  <button
                    disabled={busy}
                    aria-label={e.is_favorite ? 'Убрать из избранного' : 'В избранное'}
                    aria-pressed={e.is_favorite}
                    className={styles.bookmark}
                    onClick={() => save(e)}
                  >
                    {bookmark(e.is_favorite)}
                  </button>
                </article>
              ))}
              {page && (
                <div className={styles.tools}>
                  {num > 1 && <button onClick={() => goPage(num - 1)}>Назад</button>}
                  {page.next && (
                    <button onClick={() => goPage(nextPage(page.next) ?? num + 1)}>Дальше</button>
                  )}
                </div>
              )}
            </>
          )}{' '}
        </div>
        {id > 0 && ready && (
          <Detail
            preview={listing.find((item) => item.id === id)}
            key={id}
            id={id}
            back={() => {
              if (history.state?.detail || history.state?.fromSection) history.back()
              else {
                history.replaceState(null, '', location.pathname + location.search)
                open(0)
              }
            }}
            added={() => reload((n) => n + 1)}
            save={save}
            busy={busy}
          />
        )}
      </main>
      {!id && ready && <Navigation index={sectionIndex} offline={offline} select={section} />}
    </div>
  )
}
