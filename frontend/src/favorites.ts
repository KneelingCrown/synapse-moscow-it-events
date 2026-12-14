import { createContext } from 'react'
import type { EventSummary } from './api/events'
export const Favorites = createContext<{
  busy: boolean
  change: (e: EventSummary) => void
  flags: Record<number, boolean>
} | null>(null)
