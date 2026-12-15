import { demoEvents, filterEvents } from './local.ts'

export interface EventSummary {
  id: number
  title: string
  is_large?: boolean
  plans_count?: number
  expected_attendance?: number | null
  starts_at: string
  ends_at?: string | null
  type: string
  format: string | null
  price: number | null
  price_label?: string | null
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
  price_details?: string | null
  description?: string
  goals?: string[]
  levels?: string[]
  required_skills?: string[]
  requirements?: string
  team_min?: number | null
  team_max?: number | null
  online_url?: string | null
  registration_url?: string | null
  verified_at?: string | null
  sources?: { name: string; url: string; verified_at?: string }[]
}

const events = demoEvents(Date.now())
function findEvent(id: number) {
  const event = events.find((e) => e.id === id)
  if (!event) throw new Error('Событие не найдено')
  return event
}
function page(results: EventDetail[]) {
  return { count: results.length, next: null, results: structuredClone(results) }
}
export async function getEvents(params = new URLSearchParams()) {
  return page(filterEvents(events, params, Date.now()))
}
export async function getFavorites() {
  return page(events.filter((e) => e.is_favorite))
}
export async function getEvent(id: number) {
  return structuredClone(findEvent(id))
}
export async function setFavorite(id: number, enabled: boolean) {
  findEvent(id).is_favorite = enabled
  return { event_id: id, enabled, is_favorite: enabled }
}
