import { PersonView } from './People'
import { CollectionView } from './Collections'
import { Radar } from './Discovery'
import { Teams, TeamView, Invite, Vote } from './Teams'
import { Profile, Friend, Plans } from './Personal'
import './workspace.css'
export function Workspace({ route }: { route: string }) {
  const [name, key, event] = route.split('/')
  switch (name) {
    case 'collection':
      return <CollectionView id={Number(key)} />
    case 'radar':
      return <Radar />
    case 'teams':
      return <Teams eventId={Number(key) || undefined} />
    case 'team':
      return <TeamView id={Number(key)} eventId={Number(event) || undefined} />
    case 'proposal':
      return <Vote id={Number(key)} />
    case 'invite':
      return <Invite token={key} />
    case 'profile':
      return <Profile />
    case 'person':
      return <PersonView id={Number(key)} team={Number(event)} />
    case 'friend':
      return <Friend token={key} />
    case 'plans':
      return <Plans />
    default:
      return <a href="#catalog">Открыть каталог</a>
  }
}
export function Navigation({
  index,
  select,
  offline,
}: {
  index: number
  select: (i: number) => void
  offline: boolean
}) {
  const paths = [
    'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
    'M5 21V5q0-2 2-2h10q2 0 2 2v16l-7-5z',
    'M2 20a7 6 0 0 1 14 0M9 12a4 4 0 1 0 0-8 4 4 0 1 0 0 8M16 5a3.5 3.5 0 0 1 0 7M18 15q4 1 4 5',
    'M4 5h16v16H4zm4-2v4m8-4v4M4 10h16m-11 5 2 2 4-4',
  ]
  const labels = offline
    ? ['События', 'Избранное']
    : ['Радар', 'События', 'Избранное', 'Команды', 'Планы']
  if (!offline) paths.unshift('M21 12a9 9 0 1 1-9-9 M17 12a5 5 0 1 1-5-5 M12 12l8-8 M12 12h.1')
  return (
    <nav
      className={offline ? '' : 'dock'}
      aria-label="Разделы"
      style={{ '--index': index } as React.CSSProperties}
    >
      {labels.map((label, i) => (
        <button
          key={label}
          aria-label={label}
          title={label}
          aria-pressed={index === i}
          onClick={() => select(i)}
        >
          <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24">
            <path
              d={paths[i]}
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinejoin="round"
              fill="none"
            />
          </svg>
          {index === i && <span>{label}</span>}
        </button>
      ))}
    </nav>
  )
}
