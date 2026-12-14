export const dates = [
  ['today', 'Сегодня'],
  ['tomorrow', 'Завтра'],
  ['weekend', 'Выходные'],
]

// Stable preferences and subscriptions survive changes in the current event list.
export const goals: Record<string, string> = {
  learn: 'Получить знания',
  career: 'Найти работу или стажировку',
  networking: 'Познакомиться с людьми',
  team: 'Найти команду',
  practice: 'Получить опыт',
  showcase: 'Представить проект',
  community: 'Найти единомышленников',
}
export const levels: Record<string, string> = {
  beginner: 'Начинающий',
  junior: 'Junior',
  middle: 'Middle',
  senior: 'Senior',
}
export const interests = [
  'AI',
  'Backend',
  'Frontend',
  'UI/UX',
  'ML',
  'Data',
  'DevOps',
  'QA',
  'Mobile',
  'Security',
  'Product',
  'Архитектура',
  'Дизайн',
  'Нетворкинг',
  'Системный анализ',
  'Инфраструктура',
  'Облака',
  'Автотесты',
  'Документация',
  'AppSec',
  'Цифровизация',
  'Разработка',
]
export const subscriptions = {
  tag: interests,
  level: Object.keys(levels),
  type: ['conference', 'meetup', 'hackathon', 'webinar', 'workshop', 'forum', 'other'],
  registration: ['open', 'unknown'],
  format: ['offline', 'online', 'hybrid'],
}
export function variants(base: string[], live: string[], saved: string[]) {
  const existing = new Map(saved.map((value) => [value.trim().toLowerCase(), value]))
  const unique = new Map<string, string>()
  for (const value of [...base, ...live]) {
    const key = value.trim().toLowerCase()
    if (!unique.has(key)) unique.set(key, existing.get(key) ?? value)
  }
  return [...new Set([...unique.values(), ...saved])]
}
