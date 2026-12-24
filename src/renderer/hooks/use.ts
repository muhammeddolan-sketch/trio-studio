import { useEffect, useState } from 'react'
import type { AppEvent } from '../../shared/types/domain.ts'
import { attempt } from '../components/ui.tsx'
import { onEvent } from '../lib/api.ts'

export function useNow(running: boolean, every = 1000) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!running) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(timer)
  }, [running, every])
  return now
}

export function useWindow() {
  const [size, setSize] = useState({ width: innerWidth, height: innerHeight })
  useEffect(() => {
    const update = () => setSize({ width: innerWidth, height: innerHeight })
    addEventListener('resize', update)
    return () => removeEventListener('resize', update)
  }, [])
  return size
}

/** Sunucudan okunan ve ilgili olayda tazelenen değer. */
export function useQuery<T>(run: () => Promise<T>, deps: unknown[], refreshOn?: (event: AppEvent) => boolean) {
  const [value, setValue] = useState<T | null>(null)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let live = true
    void attempt(run).then(v => { if (live && v !== undefined) setValue(() => v) })
    return () => { live = false }
  }, [...deps, version])
  useEffect(() => refreshOn && onEvent(e => { if (refreshOn(e)) setVersion(v => v + 1) }), deps)
  return [value, () => setVersion(v => v + 1)] as const
}

export function useDebounced<T>(value: T, ms: number) {
  const [settled, setSettled] = useState(value)
  useEffect(() => { const timer = setTimeout(() => setSettled(value), ms); return () => clearTimeout(timer) }, [value, ms])
  return settled
}
