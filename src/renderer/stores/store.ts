import { useSyncExternalStore } from 'react'

export function createStore<T extends object>(initial: T) {
  let state = initial
  const listeners = new Set<() => void>()
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
  return {
    get: () => state,
    set(patch: Partial<T> | ((state: T) => Partial<T>)) {
      state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }
      for (const listener of listeners) listener()
    },
    /** Seçici her çağrıda aynı başvuruyu döndürmeli; türetilmiş dizi için useMemo kullan. */
    use: <R,>(select: (state: T) => R) => useSyncExternalStore(subscribe, () => select(state))
  }
}
