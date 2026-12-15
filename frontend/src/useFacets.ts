import {
  createContext,
  useMemo,
  useEffect,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'
import type { EventDetail } from './api/events'
import { getEvents, getEvent, offline } from './api/client'
import { facets } from './facets'
export const CatalogOptions = createContext<
  ReturnType<typeof facets> & {
    events: EventDetail[]
    partial: boolean
    loading: boolean
    requestDetails: Dispatch<SetStateAction<boolean>>
  }
>({ ...facets([], 0), events: [], partial: false, loading: false, requestDetails: () => {} })

// API 0.3.1 exposes goals and levels only on individual events.
export function useFacets(session: string, now: number, expand: boolean, fallback: boolean) {
  const [catalog, setCatalog] = useState<{ session: string; rows: EventDetail[] }>()
  const [details, setDetails] = useState<{
    source: typeof catalog
    rows: EventDetail[]
    partial: boolean
  }>()
  const [failed, fail] = useState('')
  const source = catalog?.session === session ? catalog : undefined
  const complete = details?.source === source ? details : undefined
  useEffect(() => {
    if (!session || source || !fallback) return
    const ctrl = new AbortController()
    getEvents(new URLSearchParams(), ctrl.signal)
      .then((page) => {
        if (!ctrl.signal.aborted) setCatalog({ session, rows: page.available || page.results })
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail(session)
      })
    return () => ctrl.abort()
  }, [session, source, fallback])
  useEffect(() => {
    if (!expand || offline || !source || complete) return
    const ctrl = new AbortController()
    const rows = [...source.rows]
    let next = 0,
      partial = false
    async function worker() {
      while (next < rows.length && !ctrl.signal.aborted) {
        const i = next++
        const item = rows[i]
        if (item.levels && item.goals) continue
        try {
          rows[i] = await getEvent(item.id, ctrl.signal)
        } catch {
          partial = true
        }
      }
    }
    Promise.all(Array.from({ length: 4 }, worker)).then(() => {
      if (!ctrl.signal.aborted) setDetails({ source, rows, partial })
    })
    return () => ctrl.abort()
  }, [source, complete, expand])
  const rows = complete?.rows || source?.rows
  // Rebuild choices at Moscow midnight and when an event starts or registration ends.
  const boundary =
    rows?.reduce(
      (latest, e) => {
        for (const date of [e.starts_at, e.registration_deadline]) {
          if (!date) continue
          const at = Date.parse(date)
          if (at <= now && at > latest) latest = at
        }
        return latest
      },
      Math.floor((now + 10800000) / 86400000) * 86400000 - 10800000,
    ) ?? 0
  const available = useMemo(() => facets(rows || [], boundary), [rows, boundary])
  return {
    ...available,
    events: rows || [],
    partial: complete?.partial || (!source && failed === session && !!session),
    loading: !!session && !offline && expand && !complete && (!!source || failed !== session),
    remember: setCatalog,
  }
}
