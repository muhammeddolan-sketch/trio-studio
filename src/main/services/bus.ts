import type { AppEvent } from '../../shared/types/domain.ts'

type Listener = (event: AppEvent) => void

export class Bus {
  #listeners = new Set<Listener>()
  on(listener: Listener) {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }
  emit(event: AppEvent) { for (const listener of this.#listeners) listener(event) }
}
