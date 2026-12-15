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

let finishCover: (() => void) | undefined

function moveCover(change: () => void, origin: HTMLElement | undefined, top: number, reduced: boolean) {
  finishCover?.()
  const detail = () => document.querySelector<HTMLElement>('.event-page > .event-cover')
  const thumbnail = () => origin?.querySelector<HTMLElement>('.event-cover')
  const banner = detail()
  const from = banner ?? thumbnail()
  const start = from?.getBoundingClientRect()
  const background = from && getComputedStyle(from).background
  const radius = from && getComputedStyle(from).borderTopLeftRadius
  flushSync(change)
  window.scrollTo(0, top)
  const to = banner ? thumbnail() : detail()
  if (reduced || !from || !start?.width || !to?.animate) return
  const end = to.getBoundingClientRect()
  if (!end.width || !end.height) return

  // The list is hidden during detail view. Keep a single moving frame in viewport coordinates.
  const frame = document.createElement('div')
  frame.setAttribute('aria-hidden', 'true')
  frame.className = 'cover-flight'
  const shell = to.closest('main')?.parentElement ?? document.body
  const first = from.cloneNode(true) as HTMLElement
  const last = to.cloneNode(true) as HTMLElement
  if (background) first.style.background = background
  last.style.background = getComputedStyle(to).background
  // Keep translucent thumbnail gradients opaque over the outgoing banner.
  if (banner) last.style.backgroundColor = 'var(--p)'
  frame.append(first, last)
  shell.append(frame)
  const visibility = to.style.visibility
  to.style.visibility = 'hidden'
  const pose = (rect: DOMRect, borderRadius: string) => ({
    transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`,
    width: rect.width + 'px',
    height: rect.height + 'px',
    borderRadius,
  })
  const duration = 350
  const poses = [pose(start, radius || '0px'), pose(end, getComputedStyle(to).borderTopLeftRadius)]
  const flight = frame.animate(poses, {
    duration, easing: 'cubic-bezier(.32,0,.18,1)', fill: 'both',
  })
  const label = first.querySelector('.cover-label')
  label?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 85, fill: 'both' })
  const content = banner ? origin?.closest('main > div') : to.parentElement
  content?.animate([{ opacity: 0.25 }, { opacity: 1 }], {
    duration: 220, easing: 'ease-out',
  })
  last.animate([{ opacity: 0 }, { opacity: 1 }], { delay: 75, duration: 155, fill: 'both' })
  const cleanup = () => {
    if (finishCover !== cleanup) return
    frame.remove()
    to.style.visibility = visibility
    finishCover = undefined
    window.removeEventListener('scroll', onScroll)
  }
  const onScroll = () => {
    if (Math.abs(window.scrollY - scrollStart) > 2) cleanup()
  }
  const scrollStart = window.scrollY
  window.addEventListener('scroll', onScroll, { passive: true })
  finishCover = cleanup
  flight.onfinish = flight.oncancel = cleanup
}

export function transition(change: () => void, kind: number | 'theme', origin?: HTMLElement, top = 0) {
  const root = document.documentElement
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (kind !== 'theme') return moveCover(change, origin, top, reduced)
  if (!document.startViewTransition || reduced) return flushSync(change)
  if (origin) {
    const rect = origin.getBoundingClientRect()
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    root.style.setProperty('--origin', x + 'px ' + y + 'px')
    root.style.setProperty('--radius', Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 'px')
  }
  root.dataset.motion = 'theme'
  const animation = document.startViewTransition(() => flushSync(change))
  current = animation
  animation.ready.catch(() => {})
  animation.finished.then(() => {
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
