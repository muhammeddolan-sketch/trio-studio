import { call, type Output } from '../lib/api.ts'
import { app } from './app.ts'
import { createStore } from './store.ts'

export const git = createStore<{ status: Output<'git.status'> | null; error: string | null }>({ status: null, error: null })

let running = false
let again = false
/** Dosya değiştikçe çağrılır; büyük depoda üst üste binmesin diye aynı anda tek sorgu çalışır. */
export async function refreshGit() {
  if (running) { again = true; return }
  running = true
  do {
    again = false
    const { projectId } = app.get()
    const next = projectId ? await call('git.status', { projectId }).catch((e: Error) => e.message) : null
    if (app.get().projectId === projectId) git.set(typeof next === 'string' ? { status: null, error: next } : { status: next, error: null })
    else again = true
  } while (again)
  running = false
}
addEventListener('focus', () => void refreshGit())
