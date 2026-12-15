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

function markCover(node: HTMLElement | null, active: boolean) {
  if (!node) return
  node.style.viewTransitionName = active ? 'cover' : ''
  const label = node.querySelector<HTMLElement>('.cover-label')
  if (label) label.style.viewTransitionName = active ? 'cover-label' : ''
}

export function transition(change: () => void, kind: number | 'theme', origin?: HTMLElement, top = 0) {
  const root = document.documentElement
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const cover = () => document.querySelector<HTMLElement>('.event-page > .event-cover') ??
    origin?.querySelector<HTMLElement>('.event-cover') ?? null
  const before = kind === 'theme' ? null : cover()
  if (!document.startViewTransition || reduced) {
    const rect = !reduced && before?.getBoundingClientRect()
    flushSync(change)
    if (kind === 'theme') return
    window.scrollTo(0, top)
    const node = cover()
    if (rect && rect.width && node?.animate) {
      const end = node.getBoundingClientRect()
      if (!end.width || !end.height) return
      const x = rect.left + rect.width / 2 - end.left - end.width / 2
      const y = rect.top + rect.height / 2 - end.top - end.height / 2
      node.animate([
        { transform: 'translate(' + x + 'px,' + y + 'px) scale(' + rect.width / end.width +
            ',' + rect.height / end.height + ')' },
        { transform: 'none' },
      ], { duration: 260, easing: 'cubic-bezier(.2,.75,.25,1)' })
    }
    return
  }
  if (kind === 'theme' && origin) {
    const rect = origin.getBoundingClientRect()
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    root.style.setProperty('--origin', x + 'px ' + y + 'px')
    root.style.setProperty('--radius', Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 'px')
  }
  root.dataset.motion = kind === 'theme' ? 'theme' : 'event'
  markCover(before, true)
  let after: HTMLElement | null = null
  const animation = document.startViewTransition(() => {
    markCover(before, false)
    flushSync(change)
    if (kind !== 'theme') {
      window.scrollTo(0, top)
      after = cover()
      markCover(after, true)
    }
  })
  current = animation
  animation.ready.catch(() => {})
  animation.finished.then(() => {
    if (current === animation) {
      markCover(after, false)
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
