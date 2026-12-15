import { Icon } from './Icon'
import { Loading, LoadingCards } from './Shared'
import { Panel } from './Panel'
import { CatalogOptions, useFacets } from './useFacets'
import { useAttendance } from './useAttendance'
import { Confirmation } from './Confirm'
import { catalogParams, changeFilter } from './api/filters'
import { Collections } from './Collections'
import { dates } from './options'
import { FilterFields, Feed } from './Discovery'
import { feedback, transition, useSwipe } from './motion.ts'
import { Workspace, Navigation } from './Workspace'
import { launchPath, useClock } from './useData'
import { nextPage } from './api/catalog'
import styles from './App.module.css'
import { OpenEvent } from './openEvent'
import { useState, useEffect, useCallback, type ContextType } from 'react'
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
import { Favorites } from './favorites'
import { EventCard } from './EventCard'
import { stateOf } from './lifecycle'
import Detail from './Detail'

const workspaceRoute = () =>
  location.hash === '#profile/radar'
    ? 'radar'
    : /^#(radar|team|teams|proposal|profile|plans|invite|friend|person|collection)(\/|$)/.test(
          location.hash,
        )
      ? location.hash.slice(1)
      : ''

const users = { gor: 'Гор', vanya: 'Ваня', valeriy: 'Валерий' }
type User = keyof typeof users
const errorText = (e: unknown) =>
  e instanceof Error && !(e instanceof TypeError)
    ? e.message
    : 'Сервер недоступен. Проверьте соединение.'
const readId = () => Number(location.hash.match(/^#event\/(\d+)$/)?.[1]) || 0
export default function App() {
  const now = useClock()
  const day = Math.floor((now + 10800000) / 86400000)
  const [flags, setFlags] = useState<Record<number, boolean>>({})
  const [light, theme] = useState(() => localStorage.synapseTheme === 'white')
  const [route, routeTo] = useState(workspaceRoute)
  const [id, open] = useState(readId)
  const [source, setSource] = useState<{ event: EventSummary; link: HTMLAnchorElement }>()
  const [query, setQuery] = useState(() => {
    const params = new URLSearchParams(location.search)
    return catalogParams(params)
  })
  const [feed, showFeed] = useState(false)
  const [fav, tab] = useState(false)
  const [page, setPage] = useState<CatalogPage>()
  const [sorts, setSorts] = useState({ popularity: !offline, scale: !offline })
  const [err, fail] = useState('')
  const [notice, say] = useState('')
  useEffect(() => {
    const notify = (e: Event) => say((e as CustomEvent<string>).detail)
    window.addEventListener('synapse-notice', notify)
    return () => window.removeEventListener('synapse-notice', notify)
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => say(''), 3500)
    return () => clearTimeout(timer)
  }, [notice])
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
  const [expanded, expand] = useState(false)
  const session = ready ? [user, day, authTry].join('/') : ''

  const searchParams = catalogParams(query).toString()
  const options = useFacets(session, now, expanded, fav || !!searchParams || !!err)
  const remember = options.remember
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
        if (!fav && !searchParams)
          remember((previous) => {
            const rows = data.available || data.results
            return previous?.session === session &&
              previous.rows.length === rows.length &&
              previous.rows.every((row, i) => JSON.stringify(row) === JSON.stringify(rows[i]))
              ? previous
              : { session, rows }
          })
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
  }, [ready, searchParams, fav, retry, savedPage, day, session, remember])
  useEffect(() => {
    history.scrollRestoration = 'manual'
    function navigate() {
      document.querySelectorAll<HTMLDialogElement>('dialog.panel[open]').forEach((d) => d.close())
      if (location.hash === '#favorites') {
        tab(true)
        showFeed(false)
        reload((n) => n + 1)
      }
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
        showFeed(!!history.state?.feed)
      }
      if (target && !history.state?.detail && (route || feed || fav))
        history.replaceState(
          {
            fromSection: true,
            team: route.startsWith('team/') ? Number(route.split('/')[1]) : undefined,
          },
          '',
        )
      const nextRoute = target && history.state?.detail
        ? history.state.originRoute || ''
        : workspaceRoute()
      const top = target ? 0 : history.state?.top || 0
      const move = () => {
        open(target)
        routeTo(nextRoute)
      }
      if (id && !target && history.state?.top !== undefined && source?.event.id === id) {
        transition(move, id, source.link, top)
      } else if (target && history.state?.detail && source?.event.id === target) {
        transition(move, target, source.link)
      } else {
        move()
        requestAnimationFrame(() => window.scrollTo(0, top))
      }
    }
    window.addEventListener('popstate', navigate)
    return () => window.removeEventListener('popstate', navigate)
  }, [route, feed, fav, err, id, source])
  const update = useCallback(
    (key: string, value: string, multi = false) => {
      const params = changeFilter(api, key, value, multi)
      if (params.toString() !== api) {
        fail('')
        say('')
        if (catalogParams(params).toString() !== searchParams) setPage(undefined)
        setQuery(params)
        history.replaceState(null, '', location.pathname)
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
    (key) => !['sort', 'page', 'q'].includes(key),
  ).length
  function resetOptions() {
    const params = new URLSearchParams()
    if (q.trim()) params.set('q', q.trim())
    if (params.toString() === api) return
    fail('')
    say('')
    setQuery(params)
    if (catalogParams(params).toString() !== searchParams) setPage(undefined)
    history.replaceState(null, '', location.pathname)
  }
  async function save(e: EventSummary) {
    if (busy) return false
    lock(true)
    say('')
    try {
      const result = await setFavorite(e.id, !e.is_favorite)
      setFlags((prev) => ({ ...prev, [e.id]: result.is_favorite }))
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
  const num = fav ? savedPage : nextPage('?' + query) || 1
  function goPage(n: number) {
    if (fav) {
      fail('')
      setPage(undefined)
      paginate(n)
    } else update('page', String(n))
    window.scrollTo(0, 0)
  }
  function section(i: number) {
    if (!offline && i === 0) {
      location.hash = 'radar'
      return
    }
    if (!offline) i--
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
  const sectionIndex = route.startsWith('collection/')
    ? 2
    : route === 'radar'
      ? 0
      : route === 'plans'
        ? 4
        : route.startsWith('profile') || route.startsWith('friend')
          ? -1
          : route
            ? 3
            : Number(fav) + Number(!offline)
  const swipe = useSwipe((dir) => {
    const next = sectionIndex + dir
    if (
      !id &&
      ready &&
      (!route || route === 'radar' || route === 'teams' || route === 'plans') &&
      next >= 0 &&
      next <= (offline ? 1 : 4)
    )
      section(next)
  })
  function home() {
    history.pushState(null, '', location.pathname + location.search + '#catalog')
    routeTo('')
    open(0)
    showFeed(false)
    go(false)
  }
  const openCard: ContextType<typeof OpenEvent> = (ev, event) => {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey || ev.button !== 0) return
    ev.preventDefault()
    const link = ev.currentTarget
    setSource({ event, link })
    const team = route.startsWith('team/') ? Number(route.split('/')[1]) : undefined
    history.replaceState({ ...history.state, top: window.scrollY, feed }, '')
    history.pushState({ detail: true, team, originRoute: route }, '', '#event/' + event.id)
    transition(() => {
      open(event.id)
      say('')
    }, event.id, link)
  }
  const listing = (page?.results || []).filter((e) => fav || !stateOf(e, now))
  const attendance = useAttendance(fav && !offline && !id && !route ? listing : [], now)
  const stale = !fav && !!page && listing.length !== page.results.length

  useEffect(() => {
    if (stale) {
      const timer = setTimeout(() => reload((n) => n + 1), 0)
      return () => clearTimeout(timer)
    }
  }, [stale])
  useEffect(() => {
    if (!fav && page && !page.results.length && num > 1) {
      const timer = setTimeout(() => update('page', ''), 0)
      return () => clearTimeout(timer)
    }
  }, [fav, page, num, update])
  return (
    <div
      className={light ? styles.shell + ' ' + styles.light : styles.shell}
      onClickCapture={(event) => {
        if (!event.detail || !(event.target instanceof Element)) return
        const control = event.target.closest(
          'button, a[href], [role="button"], input[type="checkbox"], input[type="radio"]',
        )
        if (control && !control.matches(':disabled, [aria-disabled="true"], [data-haptic-after]')) {
          feedback()
        }
      }}
    >
      <div
        className={styles.launch}
        aria-hidden="true"
        onPointerDown={(event) => {
          event.currentTarget.style.display = 'none'
        }}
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
      <Confirmation />
      <header>
        <button className="brand" aria-label="SYNAPSE · Все события" onClick={home}>
          <svg width="24" height="20" viewBox="0 0 26 22" aria-hidden="true">
            <path fill="currentColor" d="M6 1h19l-5 6H1zm0 7h14l5 6H11zM5 15h20l-5 6H0z" />
          </svg>
          SYNAPSE
        </button>
        {demo ? (
          <select
            aria-label="Демо-пользователь"
            disabled={!!id || busy || (!ready && !err)}
            value={user}
            onChange={(e) => {
              const next = e.target.value as User
              localStorage.synapseDemoUser = next
              setSource(undefined)
              setFlags({})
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
      <CatalogOptions.Provider value={{ ...options, requestDetails: expand }}>
        <Favorites.Provider value={{ busy, change: save, flags }}>
          <OpenEvent.Provider value={openCard}>
          <main
            {...swipe}
            onTouchStart={(e) => {
              if (!(e.target as Element).closest('.month, .folder-strip, dialog'))
                swipe.onTouchStart(e)
              else swipe.onTouchCancel()
            }}
            id="content"
            className={id && route ? 'detail-open' : undefined}
            tabIndex={-1}
          >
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
            {!ready && !err && <Loading label="Подключение…" />}
            {!offline && ready && route && <Workspace key={route} route={route} />}
            <div hidden={!!id || !ready || (!!route && !offline)}>
              <h1>{fav ? 'Избранное' : 'События Москвы'}</h1>
              {fav && !offline && !id && !route && <Collections key={retry} />}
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
                    {dates
                      .filter(([v]) => options.quick.has(v) || query.has('quick', v))
                      .map(([v, l]) => chip('quick', v, l, true))}
                    {(options.free || query.has('price_max', '0')) &&
                      chip('price_max', '0', 'Бесплатно')}
                    {(options.format.includes('offline') || query.has('format', 'offline')) &&
                      chip('format', 'offline', 'Очно', true)}
                  </div>
                  <Panel
                    title="Фильтры"
                    triggerClass="filter-trigger"
                    label={
                      <>
                        {'Фильтры' + (activeFilters ? ' · ' + activeFilters : '')}
                        <Icon name="filter" />
                      </>
                    }
                    onOpen={() => expand(true)}
                  >
                    <div className="filter-scroll">
                      <FilterFields query={query} update={update} extra={!offline} />
                      <button
                        className={styles.reset}
                        disabled={!activeFilters && !query.has('sort')}
                        onClick={resetOptions}
                      >
                        Сбросить фильтры
                      </button>
                    </div>
                    <button
                      className="solid show-results"
                      onClick={(e) => e.currentTarget.closest('dialog')?.close()}
                    >
                      {page ? 'Показать события · ' + page.count : 'К результатам'}
                    </button>
                  </Panel>
                  {!offline && (
                    <div className="switches catalogModes">
                      {['Все события', 'Подборки'].map((label, i) => (
                        <button
                          key={label}
                          aria-pressed={feed === !!i}
                          onClick={() => showFeed(!!i)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
              {feed && !fav && !route && ready ? (
                <Feed key={(user || '') + retry} query={searchParams} />
              ) : (
                <>
                  <div className={styles.tools}>
                    {!page && !err ? (
                      <Loading />
                    ) : (
                      <span role="status">
                        {page && (fav ? 'Все сохранённые · ' : 'Найдено · ') + page.count}
                      </span>
                    )}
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
                  {!page && !err && ready && <LoadingCards />}
                  {page && !listing.length && (
                    <div className={styles.facts}>
                      {fav
                        ? 'Здесь появятся сохранённые события.'
                        : 'Совпадений нет. Измените фильтры или запрос.'}
                    </div>
                  )}
                  {listing.map((e) => (
                    <EventCard
                      key={e.id}
                      action={fav ? attendance.button(e) : null}
                      event={e}
                      sort={fav ? null : query.get('sort')}
                      now={now}
                    />
                  ))}
                  {fav && attendance.error && <p role="alert">{attendance.error}</p>}
                  {page && (
                    <div className={styles.tools}>
                      {num > 1 && <button onClick={() => goPage(num - 1)}>Назад</button>}
                      {page.next && (
                        <button onClick={() => goPage(nextPage(page.next) ?? num + 1)}>
                          Дальше
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}{' '}
            </div>
            {id > 0 && ready && (
              <Detail
                teamId={history.state?.team}
                preview={
                  history.state?.detail && source?.event.id === id
                    ? source.event
                    : listing.find((item) => item.id === id)
                }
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
          </OpenEvent.Provider>
        </Favorites.Provider>
      </CatalogOptions.Provider>
      {!id && ready && <Navigation index={sectionIndex} offline={offline} select={section} />}
    </div>
  )
}
