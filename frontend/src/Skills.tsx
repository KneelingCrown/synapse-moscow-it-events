import { skillLabels as labels } from './skillLabels'

export type SkillProfile = { skills: string[]; share_skills: boolean }

export function SkillFields({ profile }: { profile: SkillProfile }) {
  const groups: [string, string[]][] = [
    ['Разработка', ['frontend', 'backend', 'mobile']],
    ['Данные и продукт', ['ml', 'data', 'product', 'ui/ux']],
    ['Качество и инфраструктура', ['qa', 'devops', 'security']],
    ['Другие', profile.skills.filter((x) => !Object.hasOwn(labels, x))],
  ]
  return (
    <>
      {groups.map(
        ([title, items]) =>
          items.length > 0 && (
            <fieldset key={title} className="choice-group">
              <legend>{title}</legend>
              <div className="tokens">
                {items.map((x) => (
                  <label key={x}>
                    <input
                      type="checkbox"
                      name="skills"
                      value={x}
                      defaultChecked={profile.skills.includes(x)}
                    />
                    <span>{labels[x] || x}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ),
      )}
      <label className="skill-consent">
        <input type="checkbox" name="share" defaultChecked={profile.share_skills} />
        Учитывать навыки в подборе для всех команд
      </label>
    </>
  )
}
