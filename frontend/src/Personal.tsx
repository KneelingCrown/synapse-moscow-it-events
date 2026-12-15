import { InvitationList, ProfileButton, type Invitation } from './Social'
import { Icon } from './Icon'
import { interests, goals, levels, subscriptions, variants } from './options'
import { Panel } from './Panel'
import { ChoiceGroup } from './ChoiceGroup'
import { useContext, useEffect } from 'react'
import { CatalogOptions } from './useFacets'
import { maxChoices } from './facets'
import { format } from './presentation'
import { PlanTools } from './PlanTools'
import { useAttendance } from './useAttendance'
import { ask } from './ask'
import { useState } from 'react'
import { write } from './api/catalog'
import {
  useClock,
  useAction,
  useData,
  useList,
  telegram,
  appUrl,
  type User,
  type LinkInfo,
} from './useData'
import { Wait, Copy, EventLink, ErrorLine } from './Shared'
import { Participation, ScheduledReminders } from './Participation'
import { overlap } from './scheduleTime'
import { Schedule } from './Schedule'
import { Activity, ClearPast } from './Activity'
import { stateOf } from './lifecycle'
import type { EventDetail } from './api/events'
import { SkillFields } from './Skills'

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
  share_activity?: boolean
  share_skills: boolean
  skills: string[]
  preferences: Preferences
}
type Friendship = { id: number; user: User; requested_by: number }
type ChoiceName = 'interests' | 'goals' | 'formats'
function Options({ name, values = [] }: { name: ChoiceName; values?: string[] }) {
  const facets = useContext(CatalogOptions)
  const [selected, pick] = useState(values)
  const choices = name === 'goals' ? facets.goals : name === 'formats' ? facets.format : facets.tag
  const base =
    name === 'interests' ? interests : name === 'goals' ? Object.keys(goals) : subscriptions.format
  const items = variants(base, choices, values)
  return (
    <ChoiceGroup
      title={{ interests: 'Темы', goals: 'Цели', formats: 'Формат' }[name]}
      count={name === 'interests'}
      items={items}
      selected={selected}
      render={(x, on, disabled) => (
        <label key={x}>
          <input
            type="checkbox"
            name={name}
            value={x}
            checked={on}
            disabled={disabled}
            onChange={() => pick(on ? selected.filter((v) => v !== x) : [...selected, x])}
          />
          <span>
            {name === 'formats'
              ? format(x)
              : name === 'goals' && Object.hasOwn(goals, x)
                ? goals[x]
                : x}
          </span>
        </label>
      )}
    />
  )
}
const sections: Record<string, string> = {
  form: 'Анкета',
  friends: 'Друзья',
  activity: 'Активность',
  notices: 'Уведомления',
}
export function Profile() {
  const facets = useContext(CatalogOptions)
  const me = useData<Me>('me/')
  const inbox = useList<Invitation>('team-invitations/', 12000)
  const [mode, set] = useState(sections[location.hash.split('/')[1]] || 'Анкета')
  const requestDetails = facets.requestDetails
  useEffect(() => {
    if (mode === 'Анкета') requestDetails(true)
  }, [mode, requestDetails])
  const a = useAction()
  const [note, say] = useState('')
  if (!me.data)
    return (
      <div className="space">
        <a href="#catalog"><Icon name="back" /> События</a>
        <Wait state={me} />
      </div>
    )
  const profile = me.data
  const pref = profile.preferences || {}
  return (
    <div className="space profile-page">
      <div className="profile-heading">
        <a href="#catalog"><Icon name="back" /> К событиям</a>
        {profile.display_name?.trim() && <h1>{profile.display_name.trim()}</h1>}
      </div>
      <div className="switches section-tabs">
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
            {key === 'notices' && !!inbox.data?.length && <span> · {inbox.data.length}</span>}
          </button>
        ))}
      </div>
      {mode === 'Анкета' && (
        <form
          key={JSON.stringify(profile)}
          className="sheet preferences"
          onSubmit={(ev) => {
            ev.preventDefault()
            const form = new FormData(ev.currentTarget)
            const field = (k: string) => String(form.get(k) || '').trim()
            if (
              form.getAll('interests').length > maxChoices ||
              form.getAll('goals').length > maxChoices
            ) {
              say('Можно выбрать до 20 тем и до 20 целей.')
              return
            }
            const prefs = {
              interests: form.getAll('interests'),
              goals: form.getAll('goals'),
              level: field('level'),
              formats: form.getAll('formats'),
              time_from: field('time_from') || null,
              time_to: field('time_to') || null,
              budget: form.has('clearBudget') ? null : (pref.budget ?? null),
              hard_budget: field('hard_budget') || null,
            }
            a.run(async () => {
              await write('me/', 'PATCH', {
                preferences: prefs,
                skills: form.getAll('skills'),
                share_skills: form.has('share'),
                share_activity: profile.share_activity === undefined ? undefined : form.has('activity'),
              })
              me.refresh()
              say('Предпочтения сохранены')
            })
          }}
        >
          <h2>Интересы</h2>
          <small>Подбор учитывает только те параметры, которые указаны у события.</small>
          <Options name="interests" values={pref.interests} />
          <Options name="goals" values={pref.goals} />
          {facets.partial && (
            <small>Не все параметры загрузились. Прежние настройки сохранены.</small>
          )}
          {facets.loading && <small role="status">Проверяем параметры событий…</small>}
          {
            <label>
              Уровень
              <select name="level" defaultValue={pref.level || ''}>
                <option value="">Любой</option>
                {variants(Object.keys(levels), facets.level, pref.level ? [pref.level] : []).map(
                  (value) => (
                    <option key={value} value={value}>
                      {levels[value] || value}
                    </option>
                  ),
                )}
              </select>
            </label>
          }
          <Options name="formats" values={pref.formats} />
          <div className="columns">
            {(['time_from', 'time_to'] as const).map((x, i) => (
              <label key={x}>
                {i ? 'До' : 'С'} · МСК
                <input type="time" name={x} defaultValue={pref[x]?.slice(0, 5)} />
              </label>
            ))}
          </div>
          {pref.budget != null && (
            <label className="skill-consent">
              <input type="checkbox" name="clearBudget" />
              Убрать прежнюю цену {pref.budget} ₽ из личного Match при сохранении
            </label>
          )}
          <label>
            Максимальная цена, ₽
            <input
              name="hard_budget"
              max={1000000000}
              type="number"
              min={0}
              defaultValue={pref.hard_budget}
            />
          </label>
          <h2>Навыки</h2>

          <SkillFields profile={profile} />
          {profile.share_activity !== undefined && (
            <>
              <h2>Видимость профиля</h2>
              <label className="skill-consent">
                <input type="checkbox" name="activity" defaultChecked={profile.share_activity} />
                Показывать друзьям интересы, навыки, число посещений и пять последних событий
              </label>
            </>
          )}
          <p role="status">{note}</p>
          <button disabled={a.busy} className="solid">
            Сохранить анкету
          </button>
          <button
            type="button"
            onClick={async () =>
              (await ask('Сбросить предпочтения для подбора?')) &&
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
        <div className="stack notice-center">
          <button
            className="telegram-toggle"
            role="switch"
            aria-checked={profile.notify}
            disabled={a.busy}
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
            Уведомления в Telegram
            <span aria-hidden="true" />
          </button>
          {!profile.bot_can_message && (
            <small>Для доставки в Telegram откройте бота и нажмите «Старт».</small>
          )}
          <ScheduledReminders />
          <h2>Входящие</h2>
          {inbox.data ? (
            <InvitationList items={inbox.data} refresh={inbox.refresh} />
          ) : (
            <Wait state={inbox} />
          )}
          <Notifications hasInvites={!!inbox.data?.length || !inbox.data} />
        </div>
      )}
      {mode === 'Друзья' && <Friends me={profile.id} />}
      {mode === 'Активность' && <Activity person={profile.id} />}
      <ErrorLine message={a.error} />
    </div>
  )
}
function Person({ user }: { user: User }) {
  const name = user.display_name.trim() || 'Пользователь'
  return (
    <div className="person">
      <span aria-hidden="true" className="avatar">
        {name
          .split(/\s+/)
          .slice(0, 2)
          .map((part) => Array.from(part)[0])
          .join('')
          .toUpperCase()}
      </span>
      <strong>{name}</strong>
    </div>
  )
}
function Friends({ me }: { me: number }) {
  const friends = useList<Friendship>('friends/', 3500)
  const pending = useList<Friendship>('friend-requests/', 2500)
  const [link, set] = useState<LinkInfo>()
  const invite = useAction()
  const action = useAction()
  const incoming = pending.data?.filter((r) => r.requested_by !== me) || []
  const outgoing = pending.data?.filter((r) => r.requested_by === me) || []
  function act(id: number, status?: 'accepted' | 'declined') {
    action.run(async () => {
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
    <div className="friends stack">
      <div className="panel-title">
        <h2>Друзья</h2>
        <Panel title="Добавить друга" label="＋ Добавить">
          <p>Отправьте ссылку другу. Он сможет открыть ваш профиль и отправить заявку.</p>
          <small>Ссылка действует 7 дней. При создании новой прежняя перестанет работать.</small>
          {link && <Copy url={appUrl(link)} />}
          <button
            className={link ? '' : 'solid'}
            disabled={invite.busy}
            onClick={() =>
              invite.run(async () => set(await write<LinkInfo>('friend-links/', 'POST', {})))
            }
          >
            {link ? 'Заменить ссылку' : 'Создать ссылку'}
          </button>
          <ErrorLine message={invite.error} />
        </Panel>
      </div>
      <ErrorLine message={action.error} />
      {!pending.data ? (
        <Wait state={pending} />
      ) : (
        incoming.length > 0 && (
          <section className="people incoming">
            <h3>Входящие заявки · {incoming.length}</h3>
            {incoming.map((r) => (
              <div className="person-row" key={r.id}>
                <Person user={r.user} />
                <div className="switches">
                  <button
                    className="solid"
                    disabled={action.busy}
                    onClick={() => act(r.id, 'accepted')}
                  >
                    Принять
                  </button>
                  <button disabled={action.busy} onClick={() => act(r.id, 'declined')}>
                    Отклонить
                  </button>
                </div>
              </div>
            ))}
          </section>
        )
      )}
      {!friends.data ? (
        <Wait state={friends} />
      ) : friends.data.length ? (
        <section className="people">
          <h3>Мои друзья · {friends.data.length}</h3>
          {friends.data.map((r) => (
            <div className="person-row" key={r.id}>
              <ProfileButton user={r.user} />
              <Panel
                title={r.user.display_name}
                label="•••"
                accessible={'Действия для ' + r.user.display_name}
              >
                <button
                  className="danger"
                  disabled={action.busy}
                  onClick={async (e) => {
                    const dialog = e.currentTarget.closest('dialog')
                    dialog?.close()
                    if (
                      await ask(
                        'Удалить из друзей?',
                        r.user.display_name + ' исчезнет из списка друзей.',
                        'Удалить',
                      )
                    )
                      act(r.id)
                  }}
                >
                  Удалить из друзей
                </button>
              </Panel>
            </div>
          ))}
        </section>
      ) : (
        pending.data &&
        !incoming.length &&
        !outgoing.length && (
          <section className="people friend-empty">
            <svg
              width="38"
              height="38"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <circle cx="9" cy="8" r="4" />
              <path d="M2 20a7 6 0 0 1 14 0M19 7v6m-3-3h6" />
            </svg>
            <strong>Пригласите первого друга</strong>
            <p>Нажмите «Добавить» и поделитесь ссылкой. Входящие заявки появятся здесь.</p>
          </section>
        )
      )}
      {outgoing.length > 0 && (
        <section className="people">
          <h3>Отправленные заявки · {outgoing.length}</h3>
          {outgoing.map((r) => (
            <div className="person-row" key={r.id}>
              <Person user={r.user} />
              <small>Ждём ответа</small>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
export function Friend({ token }: { token: string }) {
  const [other, set] = useState<User>()
  const [done, sent] = useState('')
  const a = useAction()
  return (
    <div className="space">
      <a href="#profile/friends"><Icon name="back" /> Друзья</a>
      <h1>Приглашение в друзья</h1>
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
            <p role="status">{done}</p>
          ) : (
            <button
              onClick={() =>
                a.run(async () => {
                  const result = await write<Friendship & { status: string }>(
                    'friend-requests/',
                    'POST',
                    { token },
                  )
                  sent(result.status === 'accepted' ? 'Вы уже друзья' : 'Запрос отправлен')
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
  const now = useClock()
  const plans = useList<Plan>('plans/')
  const attendance = useAttendance(plans.data || [], now)
  const a = useAction()
  return (
    <div className="space">
      <h1>Мои планы</h1>
      <small>Московское время</small>
      {!!plans.data?.length && <PlanTools events={plans.data} />}
      {plans.data && <ClearPast events={plans.data} now={now} refresh={plans.refresh} />}
      {!plans.data ? (
        <Wait state={plans} />
      ) : !plans.data.length ? (
        <>
          {' '}
          <Schedule now={now} items={[]} render={() => null} />
          <a className="item catalog-link" href="#catalog">
            <Icon name="catalog" /> Добавьте событие из каталога
          </a>
        </>
      ) : (
        <Schedule
          now={now}
          items={plans.data.map((e) => ({
            id: e.id,
            event: e,
            warning: !!e.conflicts_with.length || e.end_unknown,
          }))}
          render={({ event: e }) => (
            <div className="sheet plan" key={e.id}>
              {stateOf(e, now) && <strong>{stateOf(e, now)}</strong>}
              {attendance.button(e)}
              <EventLink event={e} showEnd={!e.end_unknown} />
              {e.conflicts_with.length > 0 && (
                <aside className="conflict">
                  <strong>
                    <svg
                      aria-hidden="true"
                      width="19"
                      height="19"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinejoin="round"
                    >
                      <path d="M12 3 1.5 21h21L12 3ZM12 9v6m0 2v2" />
                    </svg>
                    События совпадают по времени
                  </strong>
                  {plans.data
                    ?.filter((x) => e.conflicts_with.includes(x.id))
                    .map((x) => (
                      <a key={x.id} href={'#event/' + x.id}>
                        {[overlap(e, x), x.title].filter(Boolean).join(' · ')}
                      </a>
                    ))}
                  <span>Сравните расписание и выберите, какое событие оставить в планах.</span>
                </aside>
              )}
              {e.end_unknown && <small>Время окончания неизвестно</small>}
              <Participation id={e.id} event={e} />
              <button
                className="remove-plan"
                disabled={a.busy}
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
      <ErrorLine message={attendance.error} />
    </div>
  )
}
function Notifications({ hasInvites }: { hasInvites: boolean }) {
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
        !hasInvites && <small>Здесь появятся приглашения в команды, совпадения радара и обновления событий.</small>
      )}
    </>
  )
}
