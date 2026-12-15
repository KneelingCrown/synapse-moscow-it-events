import { mergeEvents, quickQueries } from '../lifecycle.ts'
import type { EventDetail, EventSummary } from './events.ts'

export type CatalogPage = {
  available?: EventSummary[]
  count: number
  next: string | null
  results: EventSummary[]
}

const messages: Record<number, string> = {
  400: 'Проверьте параметры поиска.',
  401: 'Для этого действия нужно войти через бота Telegram.',
  403: 'Нет доступа. Обновите страницу и проверьте вход.',
  404: 'Запись не найдена.',
  409: 'Данные изменились. Обновите страницу.',
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch('/api/v1/' + path, { ...init, credentials: 'include' })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new ApiError(response.status, body?.code ?? '', body?.message)
  }
  if (response.status === 204) return undefined as T
  return response.json()
}

export async function write<T>(path: string, method: string, data?: object) {
  const csrf = await request<{ csrf_token: string }>('auth/csrf/')
  return request<T>(path, {
    method,
    headers: { 'X-CSRFToken': csrf.csrf_token, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
}

// API 0.3.1 accepts one quick date. Merge before slicing to avoid gaps and duplicates.
export async function getEvents(params: URLSearchParams, signal?: AbortSignal) {
  const groups = await Promise.all(
    quickQueries(params).map((q) =>
      list<EventSummary>('events/' + (q.size ? '?' + q : ''), signal),
    ),
  )
  const rows = mergeEvents(groups, params.get('sort'), Date.now())
  const page = nextPage('?' + params) || 1
  const end = page * 20
  return {
    available: rows,
    count: rows.length,
    results: rows.slice(end - 20, end),
    next: rows.length > end ? '?page=' + (page + 1) : null,
  }
}

export async function getFavorites(signal?: AbortSignal): Promise<CatalogPage> {
  const results = await list<EventSummary>('favorites/', signal)
  return { results, count: results.length, next: null }
}

export function getEvent(id: number, signal?: AbortSignal) {
  return request<EventDetail>('events/' + id + '/', { signal })
}

export async function setFavorite(id: number, enabled: boolean) {
  await write('favorites/' + id + '/', enabled ? 'PUT' : 'DELETE')
  return { event_id: id, is_favorite: enabled }
}

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, reason?: string) {
    super(
      code === 'invite_invalid' || code === 'invite_unavailable'
        ? 'Запросите новую ссылку.'
        : code === 'reminder_exists'
          ? 'Это время уже использовалось. Выберите другое или создайте напоминание отдельно.'
          : status === 401 || code === 'not_authenticated'
            ? messages[401]
            : status === 404
              ? 'Запись не найдена.'
              : reason && /[а-яё]/i.test(reason)
                ? reason
                : (messages[status] ?? 'Сервер недоступен.'),
    )
    this.status = status
    this.code = code
  }
}
export function nextPage(next: string | null) {
  if (!next) return null
  const value = Number(new URL(next, 'http://localhost').searchParams.get('page'))
  return Number.isSafeInteger(value) && value > 0 ? value : null
}
export async function list<T>(path: string, signal?: AbortSignal) {
  const results: T[] = []
  let page = 1
  while (page) {
    const result: { results: T[]; next: string | null } = await request(
      path + (page === 1 ? '' : (path.includes('?') ? '&' : '?') + 'page=' + page),
      { signal },
    )
    results.push(...result.results)
    const next = nextPage(result.next)
    if (!next || next <= page) break
    page = next
  }
  return results
}
