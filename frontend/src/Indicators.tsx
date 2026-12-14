export function Check() {
  return (
    <svg className="done-mark" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 12l5 5L20 6" fill="none" stroke="currentColor" strokeWidth="2.5"
        strokeLinecap="round" strokeLinejoin="round" pathLength="1" />
    </svg>
  )
}

export function Meter({ value, max = 100, label }: { value: number; max?: number; label: string }) {
  return (
    <div className="meter" role="progressbar" aria-label={label}
      aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
      <span style={{ transform: 'scaleX(' + value / Math.max(1, max) + ')' }} />
    </div>
  )
}
