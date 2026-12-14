import { useRef, type TouchEvent } from 'react'
import { flushSync } from 'react-dom'
import { telegram } from './useData'

export function feedback(kind: 'light' | 'success' = 'light') {
  try {
    const haptic = telegram()?.HapticFeedback
    if (kind === 'success') haptic?.notificationOccurred('success')
    else haptic?.impactOccurred('light')
  } catch {
    // Older Telegram clients can expose the API without supporting it.
  }
}

let current: ViewTransition | undefined

export function transition(change: () => void, kind: number | 'theme', button?: HTMLElement, top = 0) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    change()
    if (kind !== 'theme') requestAnimationFrame(() => window.scrollTo(0, top))
    return
  }
  const root = document.documentElement
  if (button) {
    const rect = button.getBoundingClientRect()
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    root.style.setProperty('--origin', x + 'px ' + y + 'px')
    root.style.setProperty('--radius', Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 'px')
  }
  root.dataset.motion = kind === 'theme' ? 'theme' : 'event'
  const cover = () => document.querySelector<HTMLElement>('.event-page > .event-cover') ??
    document.querySelector<HTMLElement>('article a[href="#event/' + kind + '"] > .event-cover')
  const before = kind === 'theme' ? null : cover()
  if (before) before.style.viewTransitionName = 'cover'
  let after: HTMLElement | null = null
  const animation = document.startViewTransition(() => {
    if (before) before.style.viewTransitionName = ''
    flushSync(change)
    if (kind !== 'theme') {
      window.scrollTo(0, top)
      after = cover()
      if (after) after.style.viewTransitionName = 'cover'
    }
  })
  current = animation
  // Superseding a transition rejects ready, but its state change still runs.
  animation.ready.catch(() => {})
  animation.finished.then(() => {
    if (after) after.style.viewTransitionName = ''
    if (current === animation) {
      current = undefined
      delete root.dataset.motion
    }
  })
}

export function useSwipe(turn: (dir: number) => void, backOnly = false) {
  const start = useRef<{ x: number; y: number; at: number } | null>(null)
  return {
    onTouchStart(e: TouchEvent) {
      const t = e.touches[0]
      start.current = null
      if (e.touches.length !== 1 || t.clientX < 22 ||
        (e.target as Element).closest('input, textarea, select, [contenteditable]')) return
      start.current = { x: t.clientX, y: t.clientY, at: e.timeStamp }
    },
    onTouchCancel() { start.current = null },
    onTouchEnd(e: TouchEvent) {
      const point = start.current
      start.current = null
      if (!point || e.touches.length || e.timeStamp - point.at > 650) return
      const dx = e.changedTouches[0].clientX - point.x
      const dy = e.changedTouches[0].clientY - point.y
      if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 2 || (backOnly && dx < 0)) return
      turn(dx < 0 ? 1 : -1)
    },
  }
}
