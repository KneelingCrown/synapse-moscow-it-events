import { write } from './catalog.ts'

type MiniApp = { initData: string; ready(): void }
type Host = Pick<Window, 'location'> & { Telegram?: { WebApp?: MiniApp } }

function loadSdk() {
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    const timeout = setTimeout(failed, 10000)
    function failed() {
      clearTimeout(timeout)
      script.remove()
      reject(new Error('Не удалось загрузить Telegram. Проверьте соединение.'))
    }
    script.src = 'https://telegram.org/js/telegram-web-app.js?65'
    script.onload = () => {
      clearTimeout(timeout)
      resolve()
    }
    script.onerror = failed
    document.head.append(script)
  })
}

export async function startTelegram(host: Host) {
  const launch = new URLSearchParams(host.location.hash.slice(1)).has('tgWebAppData')
  if (!launch && !host.Telegram?.WebApp?.initData) return
  if (!host.Telegram?.WebApp) await loadSdk()
  const app = host.Telegram?.WebApp
  if (!app?.initData) throw new Error('Откройте приложение заново через бота Telegram.')
  app.ready()
  try {
    const result = await write<{ start_param?: string }>('auth/telegram/', 'POST', {
      initData: app.initData,
    })
    return result.start_param
  } catch {
    throw new Error(
      'Не удалось войти через Telegram. Повторите вход или откройте приложение заново.',
    )
  }
}
