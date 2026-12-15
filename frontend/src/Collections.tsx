import { Icon } from './Icon'
import { useState } from 'react'
import { Panel } from './Panel'
import { ask } from './ask'
import { write } from './api/catalog'
import type { EventDetail } from './api/events'
import { useList, useAction, useData } from './useData'
import { Wait, ErrorLine, EventLink } from './Shared'

type Collection = { id: number; name: string; event_ids: number[] }

function Create({ refresh }: { refresh: () => void }) {
  const action = useAction()
  return (
    <Panel title="Новая коллекция" label="＋ Создать">
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const form = e.currentTarget
          const name = String(new FormData(form).get('name')).trim()
          action.run(async () => {
            await write('collections/', 'POST', { name })
            form.reset()
            form.closest('dialog')?.close()
            refresh()
          })
        }}
      >
        <label>
          Название
          <input
            name="name"
            maxLength={70}
            required
            pattern=".*\S.*"
            placeholder="Например, Хакатоны"
          />
        </label>
        <button className="solid" disabled={action.busy}>
          Создать коллекцию
        </button>
        <ErrorLine message={action.error} />
      </form>
    </Panel>
  )
}
function count(n: number) {
  const last = n % 10
  return (
    n +
    ' ' +
    (n % 100 >= 11 && n % 100 <= 14
      ? 'событий'
      : last === 1
        ? 'событие'
        : last >= 2 && last <= 4
          ? 'события'
          : 'событий')
  )
}
export function Collections({ event, added }: { event?: EventDetail; added?: () => void }) {
  const [opened, load] = useState(false)
  const folders = useList<Collection>(!event || opened ? 'collections/' : '')
  const a = useAction()
  const create = <Create refresh={folders.refresh} />
  if (event)
    return (
      <Panel title="Коллекции" label="В коллекцию" onOpen={() => load(true)}>
        <small>Событие также сохранится в избранном.</small>
        {!folders.data ? (
          <Wait state={folders} />
        ) : (
          folders.data.map((c) => {
            const on = c.event_ids.includes(event.id)
            return (
              <button
                key={c.id}
                className="folder-choice"
                disabled={a.busy}
                aria-pressed={on}
                onClick={() =>
                  a.run(async () => {
                    await write(
                      'collections/' + c.id + '/events/' + event.id + '/',
                      on ? 'DELETE' : 'PUT',
                    )
                    if (!on) added?.()
                    folders.refresh()
                  })
                }
              >
                {on ? '✓ ' : ''}
                {c.name}
              </button>
            )
          })
        )}
        <ErrorLine message={a.error} />
        {create}
      </Panel>
    )
  return (
    <section className="space folders" aria-label="Коллекции">
      <div className="panel-title">
        <h2>Коллекции</h2>
        {create}
      </div>
      {!folders.data ? (
        <Wait state={folders} />
      ) : folders.data.length ? (
        <div className="folder-strip">
          {folders.data.map((c) => (
            <a className="folder" key={c.id} href={'#collection/' + c.id}>
              <svg
                aria-hidden="true"
                width="26"
                height="24"
                viewBox="0 0 24 24"
                stroke="currentColor"
                fill="none"
                strokeWidth="1.7"
                strokeLinejoin="round"
              >
                <path d="M2 7V5a2 2 0 0 1 2-2h6l3 3h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z" />
                <path d="M2 10h20" />
              </svg>
              <strong>{c.name}</strong>
              <small>{count(c.event_ids.length)}</small>
            </a>
          ))}
        </div>
      ) : (
        <small>Создайте коллекцию, чтобы собрать события по теме.</small>
      )}
    </section>
  )
}
function CollectionEvent({ id }: { id: number }) {
  const item = useData<EventDetail>('events/' + id + '/')
  return item.data ? <EventLink event={item.data} /> : <Wait state={item} />
}
export function CollectionView({ id }: { id: number }) {
  const list = useList<Collection>('collections/')
  const c = list.data?.find((x) => x.id === id)
  const a = useAction()
  const path = 'collections/' + id + '/'
  return (
    <div className="space">
      <a href="#favorites"><Icon name="back" /> Избранное</a>
      {!list.data ? (
        <Wait state={list} />
      ) : !c ? (
        <p>Коллекция недоступна.</p>
      ) : (
        <>
          <div className="panel-title">
            <h1>{c.name}</h1>
            <Panel title="Управление коллекцией" label="•••" accessible="Управление коллекцией">
              <form
                key={c.name}
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault()
                  const form = e.currentTarget
                  const name = String(new FormData(form).get('name')).trim()
                  a.run(async () => {
                    await write(path, 'PATCH', { name })
                    form.closest('dialog')?.close()
                    list.refresh()
                  })
                }}
              >
                <label>
                  Название
                  <input
                    name="name"
                    defaultValue={c.name}
                    maxLength={70}
                    required
                    pattern=".*\S.*"
                  />
                </label>
                <button className="solid" disabled={a.busy}>
                  Переименовать
                </button>
              </form>
              <button
                className="danger"
                disabled={a.busy}
                onClick={async () => {
                  if (
                    await ask(
                      'Удалить коллекцию «' + c.name + '»?',
                      'События останутся в избранном.',
                      'Удалить',
                    )
                  )
                    a.run(async () => {
                      await write(path, 'DELETE')
                      location.replace('#favorites')
                    })
                }}
              >
                Удалить коллекцию
              </button>
              <ErrorLine message={a.error} />
            </Panel>
          </div>
          {c.event_ids.length ? (
            <>
              <small>{count(c.event_ids.length)}</small>
              {c.event_ids.map((event) => (
                <CollectionEvent key={event} id={event} />
              ))}
            </>
          ) : (
            <div className="empty-state">
              <strong>Здесь пока нет событий</strong>
              <p>Откройте событие и нажмите «В коллекцию».</p>
              <a href="#catalog">К событиям <Icon name="next" /></a>
            </div>
          )}
        </>
      )}
    </div>
  )
}
