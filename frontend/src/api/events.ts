import example from './events.json' with { type: 'json' }

export interface EventSummary {
  id: number
  title: string
  starts_at: string
  ends_at?: string | null
  type: string
  format: string | null
  price: number | null
  tags: string[]
  registration: string
  is_favorite: boolean
  organizer?: string
  venue?: string | null
  metro?: string | null
  district?: string | null
  registration_deadline?: string | null
  cover_url?: string | null
  status?: string
}

export interface EventDetail extends EventSummary {
  description?: string
  requirements?: string
  team_min?: number | null
  team_max?: number | null
  online_url?: string | null
  registration_url?: string | null
  verified_at?: string | null
  sources?: { name: string; url: string; verified_at?: string }[]
}

interface EventPage {
  count: number
  next: string | null
  previous?: string | null
  results: EventSummary[]
}

// Временный источник А1. Каждая вкладка получает собственное состояние.
const page: EventPage = structuredClone(example)

function findEvent(id: number): EventDetail {
  const event = page.results.find(item => item.id === id)
  if (!event) throw new Error('Событие не найдено')
  return event
}

export async function getEvents(): Promise<EventPage> {
  return structuredClone(page)
}

export async function getEvent(id: number): Promise<EventDetail> {
  return structuredClone(findEvent(id))
}

export async function setFavorite(id: number, enabled: boolean) {
  const event = findEvent(id)
  event.is_favorite = enabled
  return { event_id: id, enabled, is_favorite: enabled }
}
