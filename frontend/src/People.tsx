import { Icon } from './Icon'
import { PublicProfile } from './Social'

export function PersonView({ id, team }: { id: number; team: number }) {
  return (
    <div className="space">
      <a href={team ? '#team/' + team : '#profile/friends'}>
        <Icon name="back" /> {team ? 'К команде' : 'Друзья'}
      </a>
      <PublicProfile id={id} standalone />
      <a href="#teams">Мои команды <Icon name="next" /></a>
    </div>
  )
}
