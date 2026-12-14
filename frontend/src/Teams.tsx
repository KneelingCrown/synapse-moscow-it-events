import { Schedule } from './Schedule'
import { useState } from 'react'
import { ApiError, write } from './api/catalog'
import { date } from './presentation'
import { useAction, useList, useData, appUrl, type Team, type User, type LinkInfo } from './useData'
import { Wait, Copy, EventLink, ErrorLine } from './Shared'
import type { EventSummary } from './api/events'
import { Participation } from './Participation'

type Tag = { id: number; name: string; emoji: string; color: string }
type Member = User & { role: string; tags: Tag[] }
type FullTeam = Team & { members: Member[]; tags: Tag[] }
type Proposal = {
  id: number
  team_id: number
  event_id: number
  event_title: string
  author_id: number
  comment: string
  deadline: string
  status: string
  can_vote: boolean
  total: number
  yes_count: number
  votes: (User & { choice: string | null })[]
  plan_id?: number
  actions?: { captain_instructions?: string }
}
const roles: Record<string, string> = {
  owner: 'Владелец',
  admin: 'Администратор',
  member: 'Участник',
}
const choices: Record<string, string> = { yes: 'Иду', maybe: 'Думаю', no: 'Не смогу' }
const statuses: Record<string, string> = {
  accepted: 'Согласовано',
  open: 'Голосование',
  expired: 'Не согласовано · срок истёк',
  cancelled: 'Опрос отменён',
}
export function Teams({ eventId }: { eventId?: number }) {
  const teams = useList<Team>('teams/')
  const a = useAction()
  const [code, setCode] = useState('')
  function enter(id: number) {
    location.hash = 'team/' + id + (eventId ? '/' + eventId : '')
  }
  return (
    <div className="space">
      <h1>{eventId ? 'Предложить команде' : 'Команды'}</h1>
      {eventId && <a href={'#event/' + eventId}>← Вернуться к событию</a>}
      {!teams.data ? (
        <Wait state={teams} />
      ) : teams.data.length ? (
        teams.data.map((t) => (
          <button className="item" key={t.id} onClick={() => enter(t.id)}>
            <strong>
              {t.emoji} {t.name} →
            </strong>
            <small>
              {roles[t.my_role]} · Участников: {t.member_count}
            </small>
          </button>
        ))
      ) : (
        <p>Создайте команду или откройте приглашение.</p>
      )}
      <details open={teams.data?.length === 0}>
        <summary>Создать команду</summary>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            const data = Object.fromEntries(new FormData(e.currentTarget))
            a.run(async () => enter((await write<Team>('teams/', 'POST', data)).id))
          }}
        >
          <label>
            Название
            <input required maxLength={80} name="name" placeholder="Например, SYNAPSE…" />
          </label>
          <label>
            Описание
            <input name="description" maxLength={500} />
          </label>
          <label>
            Эмодзи
            <input name="emoji" maxLength={8} />
          </label>
          <button disabled={a.busy} className="solid">
            Создать
          </button>
        </form>
      </details>
      <details>
        <summary>Ввести приглашение</summary>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            const token = code
              .trim()
              .split(/#invite\/|startapp=team_|^team_/)
              .pop()
            if (token) location.hash = 'invite/' + encodeURIComponent(token)
          }}
        >
          <label>
            Ссылка или код
            <input value={code} required onChange={(e) => setCode(e.target.value)} />
          </label>
          <button>Проверить приглашение</button>
        </form>
      </details>
      <ErrorLine message={a.error} />
    </div>
  )
}
export function Invite({ token }: { token: string }) {
  const [preview, set] = useState<Team & { expires_at: string }>()
  const a = useAction()
  return (
    <div className="space">
      <a href="#teams">← Команды</a>
      <h1>Приглашение</h1>
      {preview ? (
        <div className="sheet">
          <h2>{preview.name}</h2>
          <p>
            Участников: {preview.member_count} · Действует до {date(preview.expires_at)}
          </p>
          <button
            disabled={a.busy}
            className="solid"
            onClick={() =>
              a.run(async () => {
                const t = await write<Team>('invites/accept/', 'POST', { token })
                location.replace('#team/' + t.id)
              })
            }
          >
            Вступить в команду
          </button>
        </div>
      ) : (
        <button
          disabled={a.busy}
          onClick={() => a.run(async () => set(await write('invites/preview/', 'POST', { token })))}
        >
          Посмотреть команду
        </button>
      )}
      <ErrorLine message={a.error} />
    </div>
  )
}
function InviteTools({ id }: { id: number }) {
  const [links, set] = useState<LinkInfo[]>([])
  const a = useAction()
  return (
    <details>
      <summary>Пригласить участников</summary>
      <p>Для каждого участника создайте отдельную ссылку. Она работает один раз.</p>
      <button
        className="solid"
        disabled={a.busy}
        onClick={() =>
          a.run(async () => {
            const link = await write<LinkInfo>('teams/' + id + '/invites/', 'POST', {})
            set([link, ...links])
          })
        }
      >
        Создать ссылку
      </button>
      {links.map((l) => (
        <div key={l.id} className="sheet">
          <small>До {date(l.expires_at)} МСК</small>
          <Copy url={appUrl(l)} />
          <button
            onClick={() =>
              a.run(async () => {
                await write('invites/' + l.id + '/', 'DELETE')
                set(links.filter((x) => x !== l))
              })
            }
          >
            Отозвать
          </button>
        </div>
      ))}
      <ErrorLine message={a.error} />
    </details>
  )
}
export function TeamView({ id, eventId }: { id: number; eventId?: number }) {
  const base = 'teams/' + id + '/'
  const team = useData<FullTeam>(base, 5000)
  const proposals = useList<Proposal>(base + 'proposals/', 4500)
  const me = useData<User>('me/')
  const [tab, set] = useState('Предложения')
  const a = useAction()
  const t = team.data
  if (!t)
    return (
      <div className="space">
        <a href="#teams">← Команды</a>
        <Wait state={team} />
      </div>
    )
  return (
    <div className="space">
      <a href="#teams">← Команды</a>
      <h1>
        {t.emoji} {t.name}
      </h1>
      <small>
        {roles[t.my_role]} · Участников: {t.member_count}
      </small>
      {t.description && <p>{t.description}</p>}
      {t.my_role !== 'member' && <InviteTools id={id} />}
      {eventId ? (
        <ProposalForm team={t} eventId={eventId} />
      ) : (
        <a className="solid" href="#catalog">
          Выбрать событие
        </a>
      )}
      <div className="switches">
        {['Предложения', 'Участники', 'Планы', 'Подбор'].map((x) => (
          <button key={x} aria-pressed={tab === x} onClick={() => set(x)}>
            {x}
          </button>
        ))}
      </div>
      {tab === 'Участники' ? (
        <Members team={t} me={me.data?.id} refresh={team.refresh} />
      ) : tab === 'Подбор' ? (
        <Matches teamId={id} />
      ) : tab === 'Планы' ? (
        <TeamPlans id={id} />
      ) : !proposals.data ? (
        <Wait state={proposals} />
      ) : proposals.data.length ? (
        proposals.data.map((p) => (
          <a className="item" key={p.id} href={'#proposal/' + p.id}>
            <strong>{p.event_title}</strong>
            <small>
              {statuses[p.status]} · {p.yes_count}/{p.total} · до {date(p.deadline)}
            </small>
          </a>
        ))
      ) : (
        <p>Предложений пока нет.</p>
      )}
      {t.my_role === 'owner' && (
        <details>
          <summary>Управление командой</summary>
          <button
            onClick={() => {
              if (confirm('Удалить команду «' + t.name + '»?'))
                a.run(async () => {
                  await write(base, 'DELETE', { confirm: true })
                  location.hash = 'teams'
                })
            }}
          >
            Удалить команду
          </button>
        </details>
      )}
      <ErrorLine message={a.error} />
    </div>
  )
}
function ProposalForm({ team, eventId }: { team: Team; eventId: number }) {
  const e = useData<EventSummary>('events/' + eventId + '/')
  const [comment, set] = useState('')
  const a = useAction()
  return (
    <div className="sheet">
      {e.data ? <EventLink event={e.data} /> : <Wait state={e} />}
      <p>Голосуют текущие участники ({team.member_count}). Пригласите всех до начала опроса.</p>
      {e.data && (
        <small>
          Голосование до{' '}
          {date([e.data.starts_at, e.data.registration_deadline || e.data.starts_at].sort()[0])} МСК
        </small>
      )}
      <label>
        Комментарий
        <input maxLength={300} value={comment} onChange={(ev) => set(ev.target.value)} />
      </label>
      <button
        className="solid"
        disabled={!e.data || a.busy}
        onClick={() =>
          a.run(async () => {
            const p = await write<Proposal>('teams/' + team.id + '/proposals/', 'POST', {
              event_id: eventId,
              comment,
            })
            location.hash = 'proposal/' + p.id
          })
        }
      >
        Начать голосование
      </button>
      <ErrorLine message={a.error} />
    </div>
  )
}
export function Vote({ id }: { id: number }) {
  const path = 'proposals/' + id + '/'
  const poll = useData<Proposal>(path, 3000)
  const me = useData<User>('me/')
  const a = useAction()
  const p = poll.data
  if (!p)
    return (
      <div className="space">
        <a href="#teams">← Команды</a>
        <Wait state={poll} />
      </div>
    )
  const own = p.votes.find((v) => v.id === me.data?.id)
  return (
    <div className="space">
      <a href={'#team/' + p.team_id}>← К команде</a>
      <h1>{p.event_title}</h1>
      <a href={'#event/' + p.event_id}>Открыть карточку →</a>
      <div className="sheet">
        <small>
          {statuses[p.status]} · до {date(p.deadline)} МСК
        </small>
        {p.comment && <p>{p.comment}</p>}
        <h2 aria-live="polite">
          {p.yes_count} из {p.total} согласны
        </h2>
        <progress aria-label="Согласны" value={p.yes_count} max={p.total} />
        {p.votes.map((v) => (
          <div key={v.id} className="pair">
            <span>
              {v.display_name}
              {v.id === p.author_id ? ' · автор' : ''}
            </span>
            <b>{v.choice ? choices[v.choice] : 'Нет ответа'}</b>
          </div>
        ))}
        {p.can_vote && (
          <div className="switches">
            {Object.entries(choices).map(([choice, label]) => (
              <button
                key={choice}
                disabled={a.busy}
                aria-pressed={choice === own?.choice}
                onClick={() =>
                  a.run(async () => {
                    try {
                      await write(path + 'vote/', 'PUT', { choice })
                    } catch (e) {
                      if (!(e instanceof ApiError && e.code === 'vote_closed')) throw e
                    } finally {
                      poll.refresh()
                    }
                  })
                }
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <ErrorLine message={a.error} />
      </div>
      {p.status === 'cancelled' && (
        <a className="solid" href={'#team/' + p.team_id + '/' + p.event_id}>
          Создать новый опрос
        </a>
      )}
      {p.status === 'accepted' && (
        <>
          <p>План команды создан. Регистрация проходит у организатора.</p>
          {p.actions?.captain_instructions && <p>{p.actions.captain_instructions}</p>}
          <Accepted id={p.event_id} />
        </>
      )}
    </div>
  )
}
function Accepted({ id }: { id: number }) {
  const e = useData<EventSummary>('events/' + id + '/')
  if (!e.data) return <Wait state={e} />
  return (
    <>
      <EventLink event={e.data} />
      <Participation id={id} organizer />
    </>
  )
}

function Members({ team: t, me, refresh }: { team: FullTeam; me?: number; refresh: () => void }) {
  const base = 'teams/' + t.id + '/'
  const owner = t.my_role === 'owner'
  const manage = t.my_role !== 'member'
  const a = useAction()
  const [color, pick] = useState('#49edff')
  const [name, type] = useState('')
  const [emoji, emojiSet] = useState('')
  const [edit, editing] = useState(0)
  function change(path: string, method: string, data?: object, exit = false) {
    a.run(async () => {
      await write(base + path, method, data)
      if (exit) location.hash = 'teams'
      else refresh()
    })
  }
  return (
    <>
      <ErrorLine message={a.error} />
      {t.members.map((m) => {
        const path = 'members/' + m.id + '/'
        const ids = m.tags.map((v) => v.id)
        return (
          <div className="sheet" key={m.id}>
            <strong>
              {m.display_name}
              {m.id === me ? ' · Вы' : ''}
            </strong>
            <small>{roles[m.role]}</small>
            <div className="switches">
              {m.tags.map((tag) => (
                <span key={tag.id} style={{ borderLeft: '4px solid ' + tag.color, paddingLeft: 6 }}>
                  {tag.emoji} {tag.name}
                </span>
              ))}
            </div>
            {(manage || me === m.id) && (
              <details>
                <summary>Роль и метки</summary>
                {owner && m.id !== me && m.role !== 'owner' && (
                  <div className="stack">
                    <button
                      onClick={() =>
                        change(path, 'PATCH', { role: m.role === 'admin' ? 'member' : 'admin' })
                      }
                    >
                      {m.role === 'admin'
                        ? 'Снять права администратора'
                        : 'Назначить администратором'}
                    </button>
                    <button
                      onClick={() =>
                        confirm('Передать владение участнику ' + m.display_name + '?') &&
                        change('transfer/', 'POST', { user_id: m.id })
                      }
                    >
                      Передать владение
                    </button>
                  </div>
                )}
                <div className="switches">
                  {(manage ? t.tags : m.tags).map((tag) => (
                    <button
                      key={tag.id}
                      aria-pressed={ids.includes(tag.id)}
                      onClick={() =>
                        manage
                          ? change(path + 'tags/', 'PUT', {
                              tag_ids: ids.includes(tag.id)
                                ? ids.filter((i) => i !== tag.id)
                                : [...ids, tag.id],
                            })
                          : change('my-tags/' + tag.id + '/', 'DELETE')
                      }
                    >
                      {ids.includes(tag.id) ? '✓ ' : ''}
                      {tag.name}
                    </button>
                  ))}
                </div>
                {m.role !== 'owner' &&
                  (m.id === me || owner || (manage && m.role === 'member')) && (
                    <button
                      onClick={() =>
                        confirm(
                          'Исключить ' + m.display_name + '? Текущие голосования закроются.',
                        ) && change(path, 'DELETE', undefined, m.id === me)
                      }
                    >
                      {m.id === me ? 'Выйти из команды' : 'Исключить'}
                    </button>
                  )}
                {m.id === me && owner && <p>Перед выходом передайте владение.</p>}
              </details>
            )}
          </div>
        )
      })}
      {manage && (
        <details>
          <summary>Настроить метки</summary>
          {t.tags.map((v) => (
            <div className="pair" key={v.id}>
              <button
                onClick={() => {
                  editing(v.id)
                  type(v.name)
                  pick(v.color)
                  emojiSet(v.emoji || '')
                }}
              >
                {v.name} · Изменить
              </button>
              <button
                onClick={() => confirm('Удалить метку?') && change('tags/' + v.id + '/', 'DELETE')}
              >
                Удалить
              </button>
            </div>
          ))}
          <form
            className="stack"
            onSubmit={(ev) => {
              ev.preventDefault()
              a.run(async () => {
                await write(base + 'tags/' + (edit ? edit + '/' : ''), edit ? 'PATCH' : 'POST', {
                  name,
                  emoji,
                  color,
                })
                type('')
                emojiSet('')
                editing(0)
                refresh()
              })
            }}
          >
            <label>
              Название метки
              <input required maxLength={24} value={name} onChange={(e) => type(e.target.value)} />
            </label>
            <label>
              Символ
              <input maxLength={16} value={emoji} onChange={(e) => emojiSet(e.target.value)} />
            </label>
            <label>
              Цвет
              <input type="color" value={color} onChange={(e) => pick(e.target.value)} />
            </label>
            <b style={{ borderLeft: '5px solid ' + color, paddingLeft: 8 }}>
              {emoji} {name || 'Пример'}
            </b>
            <button>{edit ? 'Сохранить метку' : 'Создать метку'}</button>
          </form>
        </details>
      )}
    </>
  )
}
function Matches({ teamId }: { teamId: number }) {
  const data = useList<{
    event: EventSummary
    match: { score: number | null; covered: string[]; missing: string[]; size_known: boolean }
  }>('teams/' + teamId + '/matches/')
  if (!data.data) return <Wait state={data} />
  return (
    <>
      <p>Учитываются только навыки, которыми участники разрешили делиться.</p>
      {data.data.map(({ event, match: m }) => (
        <div className="sheet" key={event.id}>
          <EventLink event={event} />
          <b>{m.score === null ? 'Недостаточно данных' : m.score + '% совпадения'}</b>
          <small>
            {m.size_known ? 'Размер подходит' : 'Размер не указан'} · Есть:{' '}
            {m.covered.join(', ') || '—'} · Не хватает: {m.missing.join(', ') || '—'}
          </small>
          <a href={'#team/' + teamId + '/' + event.id}>Предложить</a>
        </div>
      ))}
    </>
  )
}
function TeamPlans({ id }: { id: number }) {
  const plans = useList<Proposal & { event: EventSummary }>('teams/' + id + '/plans/', 5000)
  if (!plans.data) return <Wait state={plans} />
  return (
    <>
      {!plans.data.length && <p>Здесь появятся решения команды.</p>}
      {
        <Schedule
          items={plans.data}
          render={(p) => (
            <a key={p.id} className="item" href={'#proposal/' + p.id}>
              <strong>{p.event.title}</strong>
              <small>
                {date(p.event.starts_at)} · {statuses[p.status]} · {p.yes_count}/{p.total}
              </small>
            </a>
          )}
        />
      }
    </>
  )
}
