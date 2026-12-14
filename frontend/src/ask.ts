export type Prompt = { title: string; body: string; action: string; finish: (yes: boolean) => void }
export let pending: Prompt | undefined
export function ask(title: string, body = '', action = 'Подтвердить') {
  if (pending) return Promise.resolve(false)
  return new Promise<boolean>((resolve) => {
    pending = {
      title,
      body,
      action,
      finish: (yes) => {
        pending = undefined
        resolve(yes)
      },
    }
    window.dispatchEvent(new Event('synapse-confirm'))
  })
}
