import { useState } from 'react'
import { write } from './api/catalog'
import { useAction, useData, useList, telegram, appUrl, type User, type LinkInfo } from './useData'
import { Wait, Copy, EventLink, ErrorLine } from './Shared'
import { Participation } from './Participation'
import { Schedule } from './Schedule'
import { kind } from './presentation'
import type { EventDetail } from './api/events'
import { Radar } from './Discovery'

type Preferences = {
  interests?: string[]
  formats?: string[]
  goals?: string[]
  level?: string
  time_from?: string
  time_to?: string
  budget?: number
  hard_budget?: number
}
type Me = User & {
  notify: boolean
  bot_can_message: boolean
  share_skills: boolean
  skills: string[]
  preferences: Preferences
}
type Friendship = { id: number; user: User; requested_by: number }
const split = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
const skills = [
  'backend',
  'frontend',
  'ui/ux',
  'ml',
  'data',
  'qa',
  'devops',
  'security',
  'mobile',
  'product',
]

const sections: Record<string, string> = {
  form: 'Анкета',
  friends: 'Друзья',
  activity: 'Активность',
  radar: 'Радар',
  notices: 'Уведомления',
}
export function Profile() {
  const me = useData<Me>('me/')
  const [mode, set] = useState(sections[location.hash.split('/')[1]] || 'Анкета')
  const a = useAction()
  const [note, say] = useState('')
  if (!me.data)
    return (
      <div className="space">
        <a href="#catalog">← События</a>
        <Wait state={me} />
      </div>
    )
  const profile = me.data
  const pref = profile.preferences || {}
  return (
    <div className="space">
      <a href="#catalog">← К событиям</a>
      <h1>{profile.display_name}</h1>
      <div className="switches">
        {Object.entries(sections).map(([key, m]) => (
          <button
            key={m}
            aria-pressed={mode === m}
            onClick={() => {
              say('')
              set(m)
              history.replaceState(null, '', '#profile/' + key)
            }}
          >
            {m}
          </button>
        ))}
      </div>
      {mode === 'Анкета' && (
        <form
          key={JSON.stringify(profile)}
          className="sheet"
          onSubmit={(ev) => {
            ev.preventDefault()
            const form = new FormData(ev.currentTarget)
            const field = (k: string) => String(form.get(k) || '').trim()
            const prefs = {
              interests: split(field('interests')),
              goals: split(field('goals')),
              level: field('level'),
              formats: form.getAll('formats'),
              time_from: field('time_from') || null,
              time_to: field('time_to') || null,
              budget: field('budget') || null,
              hard_budget: field('hard_budget') || null,
            }
            a.run(async () => {
              await write('me/', 'PATCH', {
                preferences: prefs,
                skills: form.getAll('skills'),
                share_skills: form.has('share'),
              })
              me.refresh()
              say('Предпочтения сохранены')
            })
          }}
        >
          <h2>Для тебя</h2>
          <small>Анкета добровольная. Темы и цели можно перечислить через запятую.</small>
          <label>
            Темы
            <input
              name="interests"
              defaultValue={pref.interests?.join(', ')}
              placeholder="AI, Frontend, ML…"
            />
          </label>
          <label>
            Цели
            <input
              name="goals"
              defaultValue={pref.goals?.join(', ')}
              placeholder="learn, career…"
            />
          </label>
          <small>Для учебных карточек цель learn означает «научиться новому».</small>
          <label>
            Уровень
            <select name="level" defaultValue={pref.level}>
              <option value="">Любой</option>
              <option value="junior">Junior</option>
              <option value="middle">Middle</option>
              <option value="senior">Senior</option>
            </select>
          </label>
          <div className="switches">
            {['online', 'offline', 'hybrid'].map((x, i) => (
              <label key={x}>
                <input
                  type="checkbox"
                  name="formats"
                  value={x}
                  defaultChecked={pref.formats?.includes(x)}
                />
                {['Онлайн', 'Очно', 'Гибрид'][i]}
              </label>
            ))}
          </div>
          <div className="columns">
            {(['time_from', 'time_to'] as const).map((x, i) => (
              <label key={x}>
                {i ? 'До' : 'С'} · МСК
                <input type="time" name={x} defaultValue={pref[x]?.slice(0, 5)} />
              </label>
            ))}
          </div>
          <label>
            Желаемая цена до, ₽
            <input name="budget" type="number" min={0} defaultValue={pref.budget} />
          </label>
          <label>
            Строгий лимит для рекомендаций, ₽
            <input name="hard_budget" type="number" min={0} defaultValue={pref.hard_budget} />
          </label>
          <h2>Навыки для команды</h2>
          <div className="switches">
            {skills.map((x) => (
              <label key={x}>
                <input
                  type="checkbox"
                  name="skills"
                  value={x}
                  defaultChecked={profile.skills.includes(x)}
                />
                {x}
              </label>
            ))}
          </div>
          <label>
            <input type="checkbox" name="share" defaultChecked={profile.share_skills} />
            Учитывать навыки в командном подборе
          </label>
          <p role="status">{note}</p>
          <button disabled={a.busy} className="solid">
            Сохранить анкету
          </button>
          <button
            type="button"
            onClick={() =>
              confirm('Сбросить предпочтения для подбора?') &&
              a.run(async () => {
                await write('me/', 'PATCH', { preferences: null })
                me.refresh()
                say('Анкета сброшена')
              })
            }
          >
            Сбросить предпочтения
          </button>
        </form>
      )}
      {mode === 'Уведомления' && (
        <>
          <button
            onClick={() =>
              a.run(async () => {
                const tg = telegram()
                if (!profile.notify && tg?.requestWriteAccess) {
                  const allowed = await new Promise<boolean>((resolve) =>
                    tg.requestWriteAccess!(resolve),
                  )
                  if (!allowed) throw new Error('Telegram не разрешил отправку.')
                }
                await write('me/', 'PATCH', { notify: !profile.notify })
                me.refresh()
              })
            }
          >
            {profile.notify ? 'Выключить уведомления' : 'Включить уведомления'}
          </button>
          <small>
            {profile.bot_can_message
              ? 'Бот может писать вам.'
              : 'Доставка в Telegram не подтверждена. Откройте бота и нажмите «Старт».'}
          </small>
          <Notifications />
        </>
      )}
      {mode === 'Друзья' && <Friends me={profile.id} />}
      {mode === 'Активность' && <Activity />}
      {mode === 'Радар' && <Radar />}
      <ErrorLine message={a.error} />
    </div>
  )
}
function Friends({ me }: { me: number }) {
  const friends = useList<Friendship>('friends/', 3500)
  const pending = useList<Friendship>('friend-requests/', 2500)
  const [link, set] = useState<LinkInfo>()
  const a = useAction()
  function act(id: number, status?: string) {
    a.run(async () => {
      await write(
        (status ? 'friend-requests/' : 'friends/') + id + '/',
        status ? 'PATCH' : 'DELETE',
        { status },
      )
      pending.refresh()
      friends.refresh()
    })
  }
  return (
    <>
      <button
        className="solid"
        onClick={() => a.run(async () => set(await write('friend-links/', 'POST', {})))}
      >
        Создать ссылку дружбы
      </button>
      {link && <Copy url={appUrl(link)} />}
      <ErrorLine message={a.error} />
      <h2>Запросы</h2>
      {!pending.data ? (
        <Wait state={pending} />
      ) : !pending.data.length ? (
        <p>Новых запросов нет.</p>
      ) : (
        pending.data.map((r) => (
          <div className="sheet" key={r.id}>
            <strong>{r.user.display_name}</strong>
            {me === r.requested_by ? (
              <small>Ожидает ответа</small>
            ) : (
              <div className="switches">
                <button onClick={() => act(r.id, 'accepted')}>Принять</button>
                <button onClick={() => act(r.id, 'declined')}>Отклонить</button>
              </div>
            )}
          </div>
        ))
      )}
      <h2>Мои друзья</h2>
      {!friends.data ? (
        <Wait state={friends} />
      ) : !friends.data.length ? (
        <p>Поделитесь ссылкой с другом.</p>
      ) : (
        friends.data.map((r) => (
          <div className="pair" key={r.id}>
            {r.user.display_name}
            <button onClick={() => confirm('Удалить из друзей?') && act(r.id)}>Удалить</button>
          </div>
        ))
      )}
    </>
  )
}
export function Friend({ token }: { token: string }) {
  const [other, set] = useState<User>()
  const [done, sent] = useState(false)
  const a = useAction()
  return (
    <div className="space">
      <a href="#profile">← Профиль</a>
      <h1>Дружба</h1>
      {!other ? (
        <button
          onClick={() =>
            a.run(async () => set(await write('friend-links/preview/', 'POST', { token })))
          }
        >
          Посмотреть профиль
        </button>
      ) : (
        <>
          <h2>{other.display_name}</h2>
          {done ? (
            <p>Запрос отправлен</p>
          ) : (
            <button
              onClick={() =>
                a.run(async () => {
                  await write('friend-requests/', 'POST', { token })
                  sent(true)
                })
              }
            >
              Отправить запрос
            </button>
          )}
        </>
      )}
      <ErrorLine message={a.error} />
    </div>
  )
}
type Plan = EventDetail & { conflicts_with: number[]; end_unknown: boolean }
export function Plans() {
  const plans = useList<Plan>('plans/')
  const a = useAction()
  const upcoming = useList<{ id: number; event_id: number; scheduled_at: string; state: string }>(
    'reminders/',
  )
  return (
    <div className="space">
      <h1>Мои планы</h1>
      <small>Личное расписание по Москве. Общие планы находятся в разделе «Команды».</small>
      {!plans.data ? (
        <Wait state={plans} />
      ) : !plans.data.length ? (
        <a className="item" href="#catalog">
          Добавьте событие из каталога →
        </a>
      ) : (
        <Schedule
          items={plans.data.map((e) => ({
            id: e.id,
            event: e,
            warning: e.conflicts_with.length
              ? 'Пересечение: ' +
                plans
                  .data!.filter((x) => e.conflicts_with.includes(x.id))
                  .map((x) => x.title)
                  .join(', ')
              : e.end_unknown
                ? 'Время окончания неизвестно'
                : '',
          }))}
          render={({ event: e }) => (
            <div className="sheet" key={e.id}>
              <EventLink event={e} />
              <Participation id={e.id} event={e} />
              <button
                onClick={() =>
                  a.run(async () => {
                    await write('plans/' + e.id + '/', 'DELETE')
                    plans.refresh()
                  })
                }
              >
                Удалить из планов
              </button>
            </div>
          )}
        />
      )}
      <ErrorLine message={a.error} />
      <h2>Ближайшие напоминания</h2>
      {upcoming.data
        ?.filter((r) => r.state === 'pending')
        .map((r) => (
          <a key={r.id} className="item" href={'#event/' + r.event_id}>
            {new Date(r.scheduled_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })} → К
            событию
          </a>
        ))}
      {!upcoming.data?.some((r) => r.state === 'pending') && (
        <small>Запланированных напоминаний нет</small>
      )}
    </div>
  )
}
function Activity() {
  const history = useData<{
    by_type: Record<string, number>
    by_tag: Record<string, number>
    count: number
  }>('activity/')
  const items = useList<EventDetail>('activity/')
  const a = useAction()
  if (!history.data) return <Wait state={history} />
  return (
    <>
      <h2>Посещено · {history.data.count}</h2>
      <p>
        {Object.entries(history.data.by_type)
          .map(([k, v]) => kind(k) + ' · ' + v)
          .join(', ')}
      </p>
      <p>
        {Object.entries(history.data.by_tag)
          .map(([k, v]) => k + ' · ' + v)
          .join(', ')}
      </p>
      <small>
        Отметить участие можно в карточке завершённого события из планов или избранного.
      </small>
      {items.data?.map((e) => (
        <div key={e.id} className="stack">
          <EventLink event={e} />
          <button
            onClick={() =>
              a.run(async () => {
                await write('attendance/' + e.id + '/', 'DELETE')
                items.refresh()
                history.refresh()
              })
            }
          >
            Снять отметку
          </button>
        </div>
      ))}
      <ErrorLine message={a.error} />
    </>
  )
}
function Notifications() {
  const notices = useList<{ id: number; message: string; event_id: number; proposal_id: number }>(
    'notifications/',
  )
  if (!notices.data) return <Wait state={notices} />
  return (
    <>
      {notices.data.length ? (
        notices.data.map((n) => (
          <a
            key={n.id}
            className="item"
            href={n.proposal_id ? '#proposal/' + n.proposal_id : '#event/' + n.event_id}
          >
            {n.message}
          </a>
        ))
      ) : (
        <p>Уведомлений пока нет.</p>
      )}
    </>
  )
}
