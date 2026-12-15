import { write } from './api/catalog'
import { date } from './presentation'
import { ErrorLine, Wait } from './Shared'
import { useAction, useData, useList, type User } from './useData'

type Group = { id: number; name: string }
type Person = User & {
  photo_url: string | null
  common_teams: Group[]
  invite_choices: (Group & { sent: boolean })[]
  friendship: { id: number; status: string; requested_by: number } | null
}

export function PersonView({ id, team }: { id: number; team: number }) {
  const state = useData<Person>('people/' + id + '/', 5000)
  const action = useAction()
  const person = state.data
  const link = person?.friendship
  const friends = link?.status === 'accepted'
  function change(path: string, method: string, body: object) {
    action.run(async () => {
      await write(path, method, body)
      state.refresh()
    })
  }
  return (
    <div className="space">
      <a href={team ? '#team/' + team : '#profile/friends'}>
        {team ? '← К команде' : '← Друзья'}
      </a>
      {!person ? <Wait state={state} /> : (
        <>
          <div className="sheet">
            {person.photo_url && (
              <img className="avatar" referrerPolicy="no-referrer" src={person.photo_url} alt="" />
            )}
            <h1>{person.display_name}</h1>
            {friends ? <small>У вас в друзьях</small> : !link ? (
              <button className="solid" disabled={action.busy}
                onClick={() => change('friend-requests/', 'POST', { user_id: id })}>
                Добавить в друзья
              </button>
            ) : link.requested_by === id ? (
              <button disabled={action.busy}
                onClick={() => change('friend-requests/' + link.id + '/', 'PATCH', { status: 'accepted' })}>
                Принять заявку в друзья
              </button>
            ) : <small>Заявка отправлена</small>}
          </div>
          <ErrorLine message={action.error} />
          {friends && (
            <section className="stack">
              <h2>Пригласить в команду</h2>
              {person.invite_choices.map((group) => (
                <button key={group.id} disabled={group.sent || action.busy}
                  onClick={() => change('teams/' + group.id + '/invite-friend/', 'POST', { user_id: id })}>
                  {group.name} · {group.sent ? 'Приглашение отправлено' : 'Пригласить'}
                </button>
              ))}
              {person.invite_choices.length === 0 && (
                <p>Приглашать можно в команды, где вы владелец или администратор и друга ещё нет.</p>
              )}
              <a href="#teams">Мои команды →</a>
            </section>
          )}
          <h2>Общие команды · {person.common_teams.length}</h2>
          {person.common_teams.map((group) => (
            <a key={group.id} className="item" href={'#team/' + group.id}>{group.name} →</a>
          ))}
        </>
      )}
    </div>
  )
}

type Invitation = Group & { team_id: number; sender: User; expires_at: string }

export function Invitations() {
  const inbox = useList<Invitation>('team-invitations/', 5000)
  const action = useAction()
  function reply(item: Invitation, accept: boolean) {
    action.run(async () => {
      await write('team-invitations/' + item.id + '/', accept ? 'POST' : 'DELETE')
      inbox.refresh()
      if (accept) location.hash = 'team/' + item.team_id
    })
  }
  if (!inbox.data?.length) return <ErrorLine message={inbox.error || ''} />
  return (
    <section className="stack">
      <h2>Приглашения</h2>
      <ErrorLine message={action.error} />
      {inbox.data.map((item) => (
        <div className="sheet" key={item.id}>
          <strong>{item.name}</strong>
          <small>От {item.sender.display_name} · до {date(item.expires_at)}</small>
          <div className="switches">
            <button disabled={action.busy} className="solid" onClick={() => reply(item, true)}>Вступить</button>
            <button disabled={action.busy} onClick={() => reply(item, false)}>Отклонить</button>
          </div>
        </div>
      ))}
    </section>
  )
}
