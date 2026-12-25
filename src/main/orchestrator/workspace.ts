import fs from 'node:fs/promises'
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import type { Project } from '../../shared/types/domain.ts'
import { hashOf, type Change } from '../checkpoints/checkpoints.ts'
import { parse } from '../database/db.ts'
import { hasSecretContent, isIgnored, isSecret, normalizeRel, textFile } from '../projects/safety.ts'
import { walk } from '../projects/walk.ts'

interface Item { size: number; mtime: number; hash: string; copySize: number; copyMtime: number }
interface Manifest { taskId: string | null; files: Record<string, Item> }

const maxCopy = 2_000_000
const heavy = /\.(exe|dll|so|dylib|zip|7z|rar|gz|tar|mp4|mov|avi|mkv|mp3|wav|ogg|flac|woff2?|ttf|otf|eot|pdf|db|sqlite\d?|node|wasm|bin|dat|iso|msi|msix|apk|aab|jar|class|pyc|o|a|lib|pdb|onnx|gguf|safetensors|pt)$/i
export const attachmentDir = '.trio-ek'

async function inBatches<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn))
}

/** Projenin gizli dosyalar çıkarılmış çalışma kopyası. Araçlar yalnız burada çalışır. */
export class Workspace {
  readonly dir: string
  readonly #slot: string
  readonly #project: Project
  readonly #manifest: Manifest
  /** Kopyaya alınmayan dosyalar: arayüzde uyarı olarak gösterilir. */
  skipped: { path: string; reason: string }[] = []

  constructor(slot: string, project: Project) {
    this.#slot = slot
    this.#project = project
    this.dir = path.join(slot, 'kopya')
    mkdirSync(this.dir, { recursive: true })
    this.#manifest = existsSync(this.#manifestFile) ? parse<Manifest>(readFileSync(this.#manifestFile, 'utf8'), { taskId: null, files: {} }) : { taskId: null, files: {} }
  }

  get #manifestFile() { return path.join(this.#slot, 'liste.json') }
  get taskId() { return this.#manifest.taskId }
  set taskId(id: string | null) { this.#manifest.taskId = id; this.#save() }
  #save() { writeFileSync(this.#manifestFile, JSON.stringify(this.#manifest)) }

  /** Kopyayı projenin şu anki haline getirir; yalnız değişen dosyalara dokunur. */
  async sync(signal?: AbortSignal) {
    const root = this.#project.path
    const { entries, secrets } = await walk(root, { excludes: this.#project.settings.excludes, signal })
    const files: Manifest['files'] = {}
    this.skipped = secrets.map(p => ({ path: p, reason: 'gizli' }))
    // `.git` worktree'de dosyadır, `build` adlı betik de olabilir: kopyaya girip listede görünmeyen dosya silinmiş sanılırdı.
    await inBatches(entries.filter(e => e.size <= maxCopy && !heavy.test(e.path) && !isIgnored(e.path)), 24, async entry => {
      const target = path.join(this.dir, entry.path)
      const old = this.#manifest.files[entry.path]
      const copy = await fs.stat(target).catch(() => null)
      if (old && old.size === entry.size && old.mtime === entry.mtimeMs && copy?.size === old.copySize && copy.mtimeMs === old.copyMtime) {
        files[entry.path] = old
        return
      }
      const data = await fs.readFile(path.join(root, entry.path)).catch(() => null)
      if (!data) return
      if (textFile.test(entry.path) && hasSecretContent(data.toString('utf8'))) {
        this.skipped.push({ path: entry.path, reason: 'içinde anahtar var' })
        return
      }
      await fs.mkdir(path.dirname(target), { recursive: true })
      await fs.writeFile(target, data)
      const stat = await fs.stat(target)
      files[entry.path] = { size: entry.size, mtime: entry.mtimeMs, hash: hashOf(data)!, copySize: stat.size, copyMtime: stat.mtimeMs }
    })
    signal?.throwIfAborted()
    for (const rel of await this.#list()) if (!files[rel]) await fs.rm(path.join(this.dir, rel), { force: true })
    this.#manifest.files = files
    this.#save()
  }

  async #list() {
    const found: string[] = []
    const visit = async (dir: string): Promise<void> => {
      for (const item of await fs.readdir(path.join(this.dir, dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${item.name}` : item.name
        if (item.isSymbolicLink() || isIgnored(rel) || rel === attachmentDir) continue
        if (item.isDirectory()) await visit(rel)
        else if (item.isFile()) found.push(rel)
      }
    }
    await visit('')
    return found
  }

  has(rel: string) { return existsSync(path.join(this.dir, rel)) }
  async read(rel: string) { return fs.readFile(path.join(this.dir, normalizeRel(rel))).catch(() => null) }
  async write(rel: string, data: Buffer | null) {
    const target = path.join(this.dir, normalizeRel(rel))
    if (!data) return fs.rm(target, { force: true })
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, data)
  }

  /** Kopyada değişen dosyalar. İçerikler kopyadan, karşılaştırma eşleme anındaki halden gelir. */
  async edited() {
    const { files } = this.#manifest
    const result: { path: string; data: Buffer | null }[] = []
    const present = await this.#list()
    await inBatches(present, 24, async rel => {
      const old = files[rel]
      const stat = await fs.stat(path.join(this.dir, rel))
      if (old && stat.size === old.copySize && stat.mtimeMs === old.copyMtime) return
      if (stat.size > maxCopy * 5) return
      const data = await fs.readFile(path.join(this.dir, rel))
      if (!old || hashOf(data) !== old.hash) result.push({ path: rel, data })
    })
    const seen = new Set(present)
    for (const rel of Object.keys(files)) if (!seen.has(rel)) result.push({ path: rel, data: null })
    return result.sort((a, b) => (a.path < b.path ? -1 : 1))
  }

  /** Kopyayı tazeler ve verilen değişiklikleri geri yazar: yarım kalan bir adımın izleri silinir. */
  async restore(edits: { path: string; data: Buffer | null }[]) {
    const { files } = this.#manifest
    await this.sync()
    for (const { path: rel, data } of edits) {
      await this.write(rel, data)
      // Düzenleme eski sürüme dayanır; yenisine dayanıyor görünürse kullanıcının araya giren değişikliği sorulmadan ezilir.
      if (files[rel]) this.#manifest.files[rel] = files[rel]
      else delete this.#manifest.files[rel]
    }
    this.#save()
  }

  /**
   * Kopyadaki farkı proje değişikliğine çevirir. `known(hash)` eşleme anındaki içeriği bulursa
   * araya giren düzenlemeyle birleştirme denenebilir; bulamazsa dosya çakışma sayılır.
   */
  async changes(current: (rel: string) => Buffer | null, known: (hash: string) => Buffer | null) {
    const blocked: string[] = []
    const changes: Change[] = []
    for (const { path: rel, data } of await this.edited()) {
      if (isSecret(rel) || (data && hasSecretContent(data.toString('utf8')))) { blocked.push(rel); continue }
      const base = this.#manifest.files[rel]?.hash ?? null
      const now = current(rel)
      if (hashOf(now) === base) changes.push({ path: rel, before: now, after: data })
      else {
        const before = base ? known(base) : null
        changes.push(before ? { path: rel, before, after: data } : { path: rel, before: now, after: data, stale: true })
      }
    }
    return { changes, blocked }
  }
}

/** Her görev kendi kopyasında çalışır; biten görevin kopyası sonraki göreve hazır kalır. */
export class Workspaces {
  readonly #dir: string
  readonly #open = new Map<string, Workspace>()
  constructor(dir: string) { this.#dir = dir }

  acquire(project: Project, taskId: string) {
    const existing = this.#open.get(taskId)
    if (existing) return existing
    const home = path.join(this.#dir, project.id)
    mkdirSync(home, { recursive: true })
    const busy = new Set([...this.#open.values()].map(w => w.dir))
    const slots = readdirSync(home).filter(n => /^\d+$/.test(n)).map(Number).sort((a, b) => a - b)
    const open = slots.map(n => new Workspace(path.join(home, String(n)), project))
    const workspace = open.find(w => w.taskId === taskId) ?? open.find(w => !w.taskId && !busy.has(w.dir))
      ?? new Workspace(path.join(home, String((slots.at(-1) ?? 0) + 1)), project)
    workspace.taskId = taskId
    this.#open.set(taskId, workspace)
    return workspace
  }
  release(taskId: string) {
    const workspace = this.#open.get(taskId)
    if (workspace) workspace.taskId = null
    this.#open.delete(taskId)
  }
  /** Sahibi artık olmayan kopyaları boşa çıkarır. */
  reclaim(alive: Set<string>) {
    if (!existsSync(this.#dir)) return
    for (const projectId of readdirSync(this.#dir)) for (const slot of readdirSync(path.join(this.#dir, projectId))) {
      const file = path.join(this.#dir, projectId, slot, 'liste.json')
      const manifest = existsSync(file) ? parse<Manifest | null>(readFileSync(file, 'utf8'), null) : null
      if (manifest?.taskId && !alive.has(manifest.taskId)) writeFileSync(file, JSON.stringify({ ...manifest, taskId: null }))
    }
  }
  remove(projectId: string) { rmSync(path.join(this.#dir, projectId), { recursive: true, force: true, maxRetries: 3 }) }
}
