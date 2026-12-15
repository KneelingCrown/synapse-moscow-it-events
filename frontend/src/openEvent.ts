import { createContext, type MouseEvent } from 'react'
import type { EventSummary } from './api/events'

export const OpenEvent = createContext<(ev: MouseEvent<HTMLAnchorElement>, event: EventSummary) => void>(
  () => {},
)
