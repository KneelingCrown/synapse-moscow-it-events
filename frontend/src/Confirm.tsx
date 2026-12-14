import { useEffect, useRef, useState } from 'react'

import { pending, type Prompt } from './ask'
export function Confirmation() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [prompt, set] = useState<Prompt>()
  useEffect(() => {
    const show = () => set(pending)
    const cancel = () => dialog.current?.close()
    window.addEventListener('synapse-confirm', show)
    window.addEventListener('popstate', cancel)
    return () => {
      window.removeEventListener('synapse-confirm', show)
      window.removeEventListener('popstate', cancel)
      pending?.finish(false)
    }
  }, [])
  useEffect(() => {
    if (prompt) dialog.current?.showModal()
  }, [prompt])
  if (!prompt) return null
  return (
    <dialog
      ref={dialog}
      aria-labelledby="question"
      aria-describedby="consequence"
      onClose={(ev) => {
        prompt.finish(ev.currentTarget.returnValue === 'yes')
        set(undefined)
      }}
    >
      <form method="dialog" className="stack">
        <h2 id="question">{prompt.title}</h2>
        <div id="consequence">{prompt.body}</div>
        <div className="switches">
          <button value="no">Отмена</button>
          <button className="destructive" value="yes">
            {prompt.action}
          </button>
        </div>
      </form>
    </dialog>
  )
}
