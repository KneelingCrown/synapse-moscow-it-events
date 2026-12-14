import * as network from './catalog'
import type { EventDetail } from './events'
import type { CatalogPage } from './catalog'

export type { CatalogPage }
export const demo = import.meta.env.DEV && import.meta.env.MODE === 'demo'
export const offline = import.meta.env.MODE === 'offline' || import.meta.env.MODE === 'development'

interface Catalog {
  getEvents(params: URLSearchParams, signal?: AbortSignal): Promise<CatalogPage>
  getFavorites(page?: number, signal?: AbortSignal): Promise<CatalogPage>
  getEvent(id: number, signal?: AbortSignal): Promise<EventDetail>
  setFavorite(id: number, enabled: boolean): Promise<{ event_id: number; is_favorite: boolean }>
}
async function source(): Promise<Catalog> {
  if (import.meta.env.MODE === 'offline' || import.meta.env.MODE === 'development')
    return import('./events')
  return network
}
export const getEvents: Catalog['getEvents'] = async (...args) =>
  (await source()).getEvents(...args)
export const getFavorites: Catalog['getFavorites'] = async (...args) =>
  (await source()).getFavorites(...args)
export const getEvent: Catalog['getEvent'] = async (...args) => (await source()).getEvent(...args)
export const setFavorite: Catalog['setFavorite'] = async (...args) =>
  (await source()).setFavorite(...args)

export async function startSession(user?: 'gor' | 'vanya' | 'valeriy') {
  if (import.meta.env.DEV && import.meta.env.MODE === 'demo') {
    const { loginDemo } = await import('./demo')
    await loginDemo(user ?? 'gor')
  } else if (!offline) {
    const { startTelegram } = await import('./telegram')
    return startTelegram(window)
  }
}
