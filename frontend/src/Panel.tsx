import { useRef, useId, type ReactNode } from 'react'

export function Panel({
  title,
  children,
  label = title,
  accessible,
  onOpen,
  triggerClass,
}: {
  title: string
  children: ReactNode
  label?: string
  accessible?: string
  onOpen?: () => void
  triggerClass?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useId()
  return (
    <>
      <button
        type="button"
        className={triggerClass}
        aria-label={accessible}
        aria-haspopup="dialog"
        onClick={() => {
          onOpen?.()
          ref.current?.showModal()
        }}
      >
        {label}
      </button>
      <dialog ref={ref} aria-labelledby={heading} className="panel">
        <div className="space">
          <div className="panel-title">
            <h2 id={heading}>{title}</h2>
            <button type="button" aria-label="Закрыть" onClick={() => ref.current?.close()}>
              ×
            </button>
          </div>
          {children}
        </div>
      </dialog>
    </>
  )
}
