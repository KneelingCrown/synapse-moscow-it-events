import { useState } from 'react'
import { write } from './api/catalog'
import { useAction } from './useData'
import { ErrorLine } from './Shared'

export type SkillProfile = { skills: string[]; share_skills: boolean }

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

export function SkillFields({ profile }: { profile: SkillProfile }) {
  return (
    <>
      <div className="skill-options">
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
      <label className="skill-consent">
        <input type="checkbox" name="share" defaultChecked={profile.share_skills} />
        Учитывать навыки в подборе для всех моих команд
      </label>
    </>
  )
}

export function TeamSkills({ profile, saved }: { profile: SkillProfile; saved: () => void }) {
  const action = useAction()
  const [note, setNote] = useState('')
  return (
    <details>
      <summary>Мои навыки</summary>
      <form
        className="stack"
        onChange={() => setNote('')}
        onSubmit={(e) => {
          e.preventDefault()
          const form = new FormData(e.currentTarget)
          action.run(async () => {
            await write('me/', 'PATCH', {
              skills: form.getAll('skills'),
              share_skills: form.has('share'),
            })
            saved()
            setNote('Навыки сохранены')
          })
        }}
      >
        <SkillFields profile={profile} />
        <button className="solid" disabled={action.busy}>Сохранить навыки</button>
        {note && <small role="status">{note}</small>}
        <ErrorLine message={action.error} />
      </form>
    </details>
  )
}
