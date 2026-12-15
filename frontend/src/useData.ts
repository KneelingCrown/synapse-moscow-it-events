import { useEffect, useState, useCallback, useRef } from 'react'
import { request, list } from './api/catalog'
export function problem(e: unknown) {
  return e instanceof Error && !(e instanceof TypeError)
    ? e.message
    : 'Нет связи с сервером. Повторите попытку.'
}
export function useData<T>(path: string, interval = 0, all = false) {
  const [revision, set] = useState(0)
  const [state, update] = useState<{ path: string; data?: T; error?: string }>({ path: '' })
  const refresh = useCallback(() => set((x) => x + 1), [])
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    const { signal } = controller
    let timer: number | undefined
    async function load() {
      try {
        const data = all ? ((await list(path, signal)) as T) : await request<T>(path, { signal })
        if (!signal.aborted) update({ path, data })
      } catch (e) {
        if (!signal.aborted) update({ path, error: problem(e) })
      }
      if (interval && !signal.aborted) timer = window.setTimeout(load, interval)
    }
    load()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [path, revision, interval, all])
  return { ...(state.path === path ? state : {}), refresh }
}
export function useList<T>(path: string, interval = 0) {
  return useData<T[]>(path, interval, true)
}
export function useAction() {
  const [error, fail] = useState('')
  const [busy, set] = useState(false)
  const lock = useRef(false)
  async function run(fn: () => Promise<unknown>) {
    if (lock.current) return
    lock.current = true
    set(true)
    fail('')
    try {
      await fn()
    } catch (e) {
      fail(problem(e))
    } finally {
      lock.current = false
      set(false)
    }
  }
  return { busy, error, run }
}
export function launchPath(param: string) {
  const m = param.match(/^(team|friend|event|proposal)_([\w-]+)$/)
  return m ? '#' + (m[1] === 'team' ? 'invite' : m[1]) + '/' + m[2] : ''
}
export type User = { id: number; display_name: string; photo_url?: string | null }
export type Team = {
  id: number
  name: string
  tag?: string | null
  member_count: number
  my_role: string
  emoji?: string
  description: string
}
export type LinkInfo = {
  id: number
  token: string
  url: string | null
  expires_at: string
  start_param: string
}
export function appUrl(data: LinkInfo) {
  return data.url || location.origin + location.pathname + launchPath(data.start_param)
}

export function useClock() {
  const [now, set] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return now
}
type TelegramActions = {
  HapticFeedback?: {
    notificationOccurred: (kind: 'success') => void
    impactOccurred: (kind: 'light') => void
  }
  requestWriteAccess?: (cb: (ok: boolean) => void) => void
  shareMessage?: (id: string, cb: (ok: boolean) => void) => void
}
export function telegram() {
  return (window as Window & { Telegram?: { WebApp?: TelegramActions } }).Telegram?.WebApp
}
