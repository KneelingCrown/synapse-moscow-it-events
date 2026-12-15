import styles from './App.module.css'
import { useState } from 'react'
import type { EventDetail } from './api/events'
import { safe } from './safeUrl'
export function Cover({ event: e, compact = false }: { event: EventDetail; compact?: boolean }) {
  const [failed, setFailed] = useState<string>()
  if (failed !== e.cover_url && safe(e.cover_url))
    return (
      <img
        className={'event-cover ' + (compact ? styles.day : styles.art)}
        loading={compact ? 'lazy' : 'eager'}
        alt=""
        src={e.cover_url!}
        onError={() => setFailed(e.cover_url!)}
        width={compact ? 62 : 580}
        height={compact ? 64 : 160}
      />
    )
  if (compact)
    return (
      <div className={'event-cover ' + styles.day} aria-hidden="true">
        <b className="cover-label">{(
          {
            Backend: 'BE',
            Frontend: 'FE',
            Security: 'SEC',
            DevOps: 'OPS',
            Product: 'PM',
            Mobile: 'APP',
            'UI/UX': 'UX',
          } as Record<string, string>
        )[e.tags[0]] ||
          e.tags[0]?.slice(0, 4) ||
          'IT'}</b>
      </div>
    )
  return (
    <div className={'event-cover ' + styles.art} aria-hidden="true">
      <svg viewBox="0 0 350 130" preserveAspectRatio="xMidYMid slice">
        {Array.from({ length: 76 }, (_, j) => (
          <ellipse
            key={j}
            transform={`translate(${148 + j * 2.7} ${65 + 40 * Math.sin(j * 0.083 + e.id / 5)}) rotate(${j * 2.3 - 54})`}
            rx="75"
            ry="31"
            fill="none"
            stroke={j >= 37 && j <= 40 ? '#49edff' : '#e7e9f288'}
            strokeWidth={j >= 37 && j <= 40 ? 2 : 0.8}
          />
        ))}
      </svg>
      <b className="cover-label">{e.tags[0] || 'IT'}</b>
    </div>
  )
}
