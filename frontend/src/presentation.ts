const formats: Record<string, string> = { offline: 'Очно', online: 'Онлайн', hybrid: 'Гибрид' }
const kinds: Record<string, string> = {
  meetup: 'Митап',
  conference: 'Конференция',
  hackathon: 'Хакатон',
  webinar: 'Вебинар',
  workshop: 'Воркшоп',
  forum: 'Форум',
  other: 'Событие',
}
export const format = (key?: string | null) => formats[key ?? ''] ?? 'Формат не указан'
export const kind = (key: string) => kinds[key] ?? 'Событие'
export function date(value: string) {
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Moscow',
  }).format(new Date(value))
}
