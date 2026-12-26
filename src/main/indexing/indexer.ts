import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { IndexStatus } from '../../shared/types/domain.ts'
import type { Projects } from '../projects/projects.ts'
import { isIgnored } from '../projects/safety.ts'
import type { Bus } from '../services/bus.ts'
import type { SettingsService } from '../services/settings.ts'
import { IndexStore, type IndexResult } from './store.ts'
import type { IndexJob } from './worker.ts'

export class Indexer {
  readonly #dir: string
  readonly #bus: Bus
  readonly #projects: Projects
  readonly #settings: SettingsService
  readonly #workerFile: URL
  readonly #status = new Map<string, IndexStatus>()
  readonly #waiting = new Map<number, { resolve: (r: IndexResult) => void; reject: (e: Error) => void }>()
  readonly #running = new Map<string, Promise<void>>()
  readonly #again = new Set<string>()
  /** İzleyicinin yeni tarama başlatabileceği en erken an. */
  readonly #restUntil = new Map<string, number>()
  #worker: Worker | null = null
  #next = 1
  #watch: { projectId: string; path: string; stop: () => void } | null = null
  #closed = false

  constructor(options: { dir: string; bus: Bus; projects: Projects; settings: SettingsService; worker: URL }) {
    this.#dir = options.dir
    this.#bus = options.bus
    this.#projects = options.projects
    this.#settings = options.settings
    this.#workerFile = options.worker
  }

  #file(projectId: string) { return path.join(this.#dir, `${projectId}.db`) }

  #job(job: Omit<IndexJob, 'id'>) {
    if (!this.#worker) {
      const worker = this.#worker = new Worker(this.#workerFile)
      const fail = (error: Error) => {
        if (this.#worker === worker) this.#worker = null
        for (const w of this.#waiting.values()) w.reject(error)
        this.#waiting.clear()
      }
      worker.on('message', (m: { id: number; result?: IndexResult; error?: string }) => {
        const waiting = this.#waiting.get(m.id)
        this.#waiting.delete(m.id)
        if (m.result) waiting?.resolve(m.result)
        else waiting?.reject(new Error(m.error))
      })
      worker.on('error', fail)
      worker.on('exit', () => fail(new Error('Dizinleme durdu.')))
      worker.unref()
    }
    const id = this.#next++
    return new Promise<IndexResult>((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject })
      this.#worker!.postMessage({ id, ...job })
    })
  }

  status(projectId: string): IndexStatus {
    return this.#status.get(projectId) ?? { projectId, state: 'idle', files: 0, indexed: 0, updatedAt: null, error: null }
  }
  #set(status: IndexStatus) {
    this.#status.set(status.projectId, status)
    this.#bus.emit({ type: 'index', status })
  }

  /** Aynı proje için gelen istekler birleşir; tarama sürerken gelen değişiklik bir tur daha ister. */
  refresh(projectId: string): Promise<void> {
    if (this.#closed) return Promise.resolve()
    const running = this.#running.get(projectId)
    if (running) { this.#again.add(projectId); return running }
    const project = this.#projects.get(projectId)
    if (!this.#settings.get('index.enabled') || project.missing) return Promise.resolve()
    const work = (async () => {
      do {
        this.#again.delete(projectId)
        this.#set({ ...this.status(projectId), state: 'scanning', error: null })
        const started = Date.now()
        try {
          const { files, indexed } = await this.#job({ file: this.#file(projectId), root: project.path, excludes: project.settings.excludes, maxFileKb: this.#settings.get('index.maxFileKb') })
          this.#set({ projectId, state: 'ready', files, indexed, updatedAt: Date.now(), error: null })
        } catch (error) { this.#set({ ...this.status(projectId), state: 'error', error: (error as Error).message }) }
        // Büyük projede tek tarama saniyelerce işlemci harcar; dosya sürekli değişirken bilgisayarı yormasın.
        this.#restUntil.set(projectId, Date.now() + Math.min(30_000, (Date.now() - started) * 10))
      } while (!this.#closed && this.#again.has(projectId))
    })().finally(() => this.#running.delete(projectId))
    this.#running.set(projectId, work)
    return work
  }

  async use<T>(projectId: string, fn: (store: IndexStore) => T): Promise<T | null> {
    if (!this.#settings.get('index.enabled')) return null
    if (this.status(projectId).state !== 'ready') await this.refresh(projectId)
    if (!fs.existsSync(this.#file(projectId))) return null
    const store = new IndexStore(this.#file(projectId))
    try { return fn(store) } finally { store.close() }
  }

  /** Yalnız açık projeyi izler. */
  watch(projectId: string | null) {
    const project = projectId ? this.#projects.get(projectId) : null
    if (project && this.#watch?.projectId === project.id && this.#watch.path === project.path) return
    this.#watch?.stop()
    this.#watch = null
    if (!projectId || !project || project.missing) return
    let dirs = new Set<string>()
    let timer: NodeJS.Timeout | undefined
    let gitTimer: NodeJS.Timeout | undefined
    let scanTimer: NodeJS.Timeout | undefined
    let stopped = false
    const rescan = () => {
      clearTimeout(scanTimer)
      if (stopped) return
      const running = this.#running.get(projectId)
      if (running) { void running.then(rescan); return }
      const rest = (this.#restUntil.get(projectId) ?? 0) - Date.now()
      if (rest > 0) scanTimer = setTimeout(rescan, rest)
      else void this.refresh(projectId)
    }
    const watcher = fs.watch(project.path, { recursive: true }, (_, name) => {
      const rel = (name ?? '').replaceAll('\\', '/')
      if (/^\.git\/(index|HEAD|MERGE_HEAD|packed-refs|refs\/.*(?<!\.lock))$/.test(rel)) {
        clearTimeout(gitTimer)
        gitTimer = setTimeout(() => this.#bus.emit({ type: 'git', projectId }), 400)
      }
      if (isIgnored(rel) || /(^|\/)\.trio-\w+\.tmp$/.test(rel)) return
      dirs.add(rel.includes('/') ? path.posix.dirname(rel) : '')
      clearTimeout(timer)
      timer = setTimeout(() => {
        this.#bus.emit({ type: 'files', projectId, dirs: [...dirs] })
        dirs = new Set()
        rescan()
      }, 400)
    })
    // Bekleyen tarama da iptal edilir: kapanıştan sonra çalışırsa kapalı veritabanına dokunur ve hata penceresi uygulamayı kilitler.
    const stop = () => { stopped = true; clearTimeout(timer); clearTimeout(gitTimer); clearTimeout(scanTimer); watcher.close() }
    watcher.on('error', () => { stop(); if (this.#watch?.stop === stop) this.#watch = null })
    this.#watch = { projectId, path: project.path, stop }
    void this.refresh(projectId)
  }

  remove(projectId: string) { for (const s of ['', '-wal', '-shm']) fs.rmSync(this.#file(projectId) + s, { force: true }) }
  async close() {
    this.#closed = true
    this.watch(null)
    await this.#worker?.terminate()
  }
}
