import { write } from './catalog.ts'
export function loginDemo(user: 'gor' | 'vanya' | 'valeriy' | 'guest') {
  return write<{ display_name: string }>('auth/demo/', 'POST', { user })
}
