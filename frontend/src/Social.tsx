import { useState } from 'react'
import { write } from './api/catalog'
import { skillLabels } from './skillLabels'
import { Icon } from './Icon'
import { Panel } from './Panel'
import { date } from './presentation'
import { ErrorLine, Wait } from './Shared'
import { useAction, useData, useList, type User } from './useData'

type Person = User & {
  common_teams: { id: number; name: string }[]
  friendship: { id: number; status: 'pending' | 'accepted'; requested_by: number } | null
  invite_choices: { id: number; name: string; sent: boolean }[]
  activity?: {
    skills: string[]
    interests: string[]
    count: number
    recent: { id: number; title: string; starts_at: string }[]
  } | null
}

export type Invitation = {
  id: number
  team_id: number
  name: string
  sender: User
  expires_at: string
}

function Avatar({ user }: { user: User }) {
  const [failed, setFailed] = useState(false)
  const name = user.display_name.trim() || 'Пользователь'
  return user.photo_url?.startsWith('https://') && !failed ? (
    <img className="avatar" alt="" src={user.photo_url} referrerPolicy="no-referrer"
      onError={() => setFailed(true)} />
  ) : (
    <span aria-hidden="true" className="avatar">
      {name.split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('').toUpperCase()}
    </span>
  )
}

export function ProfileButton({ user }: { user: User }) {
  const [open, setOpen] = useState(false)
  return (
    <Panel
      title={user.display_name}
      accessible={'Профиль · ' + user.display_name}
      triggerClass="profile-trigger"
      label={<><Avatar user={user} /><strong>{user.display_name}</strong><Icon name="next" /></>}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
    >
      {open && <PublicProfile id={user.id} />}
    </Panel>
  )
}

function SendInvite({ team, user, label, sent = false, onSent }: {
  team: number
  user: number
  label: string
  sent?: boolean
  onSent?: () => void
}) {
  const action = useAction()
  const [done, setDone] = useState(false)
  return (
    <div>
      <button type="button" className="invite-row" disabled={sent || done || action.busy}
        onClick={() => action.run(async () => {
          await write('teams/' + team + '/invite-friend/', 'POST', { user_id: user })
          setDone(true)
          onSent?.()
        })}>
        <strong>{label}</strong>
        <span aria-live="polite">{sent || done ? 'Отправлено' : action.busy ? 'Отправляем…' : 'Пригласить'}</span>
      </button>
      <ErrorLine message={action.error} />
    </div>
  )
}

export function PublicProfile({ id, standalone }: { id: number; standalone?: boolean }) {
  const profile = useData<Person>('people/' + id + '/', 10000)
  const action = useAction()
  const person = profile.data
  if (!person) return <Wait state={profile} />
  const { friendship, common_teams, invite_choices, activity } = person
  const friends = friendship?.status === 'accepted'
  function respond(status: 'accepted' | 'declined') {
    if (!friendship) return
    action.run(async () => {
      await write('friend-requests/' + friendship.id + '/', 'PATCH', { status })
      profile.refresh()
    })
  }
  return (
    <>
      {standalone && <h1>{person.display_name}</h1>}
      <div className="profile-summary">
        <Avatar user={person} />
        <strong role="status">
          {friends ? 'У вас в друзьях' : !friendship ? 'В одной команде' :
            friendship.requested_by === id ? 'Хочет добавить вас в друзья' : 'Заявка отправлена'}
        </strong>
      </div>
      {!friendship && (
        <button className="solid" disabled={action.busy} onClick={() => action.run(async () => {
          await write('friend-requests/', 'POST', { user_id: id })
          profile.refresh()
        })}>Добавить в друзья</button>
      )}
      {!friends && friendship?.requested_by === id && (
        <div className="switches">
          <button className="solid" disabled={action.busy} onClick={() => respond('accepted')}>Принять</button>
          <button disabled={action.busy} onClick={() => respond('declined')}>Отклонить</button>
        </div>
      )}
      <ErrorLine message={action.error} />
      {common_teams.length > 0 && (
        <section className="stack social-section">
          <h3>Общие команды · {common_teams.length}</h3>
          {common_teams.map((t) => <a key={t.id} href={'#team/' + t.id}
            onClick={(e) => e.currentTarget.closest('dialog')?.close()}>{t.name} <Icon name="next" /></a>)}
        </section>
      )}
      {invite_choices.length > 0 && (
        <section className="stack social-section">
          <h3>Пригласить в команду</h3>
          {invite_choices.map((t) => (
            <SendInvite key={t.id + '-' + t.sent} team={t.id} user={id} label={t.name} sent={t.sent} onSent={profile.refresh} />
          ))}
        </section>
      )}
      {friends && invite_choices.length === 0 && (
        <small>Для приглашения нужна команда, которой вы управляете и в которой ещё нет друга.</small>
      )}
      {activity && (
        <section className="stack social-section">
          <h3>Активность</h3>
          {activity.interests.length > 0 && <p>Интересы · {activity.interests.join(', ')}</p>}
          {activity.skills.length > 0 && <p>Навыки · {activity.skills.map((s) => skillLabels[s] || s).join(', ')}</p>}
          <strong>Посещено событий · {activity.count}</strong>
          {activity.recent.map((event) => (
            <a className="item" key={event.id} href={'#event/' + event.id}
              onClick={(e) => e.currentTarget.closest('dialog')?.close()}>
              <strong>{event.title}</strong>
              <small>{date(event.starts_at)} МСК</small>
            </a>
          ))}
        </section>
      )}
      {friends && activity === null && <small>Друг не открыл доступ к активности.</small>}
    </>
  )
}

export function InviteFriends({ team, members }: { team: number; members: User[] }) {
  const friends = useList<{ user: User }>('friends/')
  if (!friends.data) return <Wait state={friends} />
  const choices = friends.data.filter(({ user }) => !members.some((m) => m.id === user.id))
  return (
    <>
      <h3>Друзья</h3>
      {choices.map(({ user }) => (
        <SendInvite key={user.id} team={team} user={user.id} label={user.display_name} />
      ))}
      {!choices.length && <small>{friends.data.length ? 'Все друзья уже в команде.' :
        'Когда добавите друзей, сможете приглашать их здесь.'}</small>}
      <h3>По ссылке</h3>
    </>
  )
}

export function InvitationList({ items, refresh }: { items: Invitation[]; refresh: () => void }) {
  const action = useAction()
  function respond(item: Invitation, accept: boolean) {
    action.run(async () => {
      try {
        await write('team-invitations/' + item.id + '/', accept ? 'POST' : 'DELETE')
        if (accept) location.hash = 'team/' + item.team_id
      } finally {
        refresh()
      }
    })
  }
  return (
    <>
      <ErrorLine message={action.error} />
      {items.map((item) => (
        <section key={item.id} className="sheet">
          <strong>{item.sender.display_name} приглашает в команду «{item.name}»</strong>
          <small>До {date(item.expires_at)} МСК</small>
          <div className="switches">
            <button className="solid" disabled={action.busy} onClick={() => respond(item, true)}>Вступить</button>
            <button disabled={action.busy} onClick={() => respond(item, false)}>Отклонить</button>
          </div>
        </section>
      ))}
    </>
  )
}
