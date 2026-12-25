import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { applyPatch, diffArrays, diffLines, structuredPatch, type StructuredPatchHunk } from 'diff'
import type { Checkpoint, CheckpointFile } from '../../shared/types/domain.ts'
import { newId, type Db } from '../database/db.ts'
import type { Projects } from '../projects/projects.ts'
import { normalizeRel, resolveInside } from '../projects/safety.ts'
import type { Bus } from '../services/bus.ts'

export interface Change {
  path: string
  before: Buffer | null
  after: Buffer | null
  /** Görev sürerken dosya dışarıda değişti: kendiliğinden yazılmaz. */
  stale?: boolean
}

export interface FileDiff {
  file: CheckpointFile
  binary: boolean
  before: string
  after: string
  hunks: StructuredPatchHunk[]
}

interface Row { id: string; project_id: string; task_id: string | null; name: string; kind: Checkpoint['kind']; status: Checkpoint['status']; created_at: number }
interface FileRow { id: number; checkpoint_id: string; path: string; action: CheckpointFile['action']; status: CheckpointFile['status']; before_hash: string | null; after_hash: string | null; added: number; removed: number }

export const hashOf = (data: Buffer | null) => (data ? createHash('sha256').update(data).digest('hex') : null)
const isBinary = (data: Buffer | null) => !!data && data.subarray(0, 8000).includes(0)
const asText = (data: Buffer | null) => data?.toString('utf8') ?? ''
const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/** Düzenleyici satır sonlarını tek türe çevirir. İki türün karıştığı dosyada dokunulmayan satır kendi sonunu korur. */
export function keepLineEnds(before: string, after: string) {
  if (!before.includes('\r\n') || !/(^|[^\r])\n/.test(before)) return after
  const [old, next] = [before.split('\n'), after.split('\n')]
  const bare = (line: string) => line.replace(/\r$/, '')
  let [o, n] = [0, 0]
  return diffArrays(old.map(bare), next.map(bare)).flatMap(part => {
    if (part.removed) { o += part.value.length; return [] }
    const [from, at] = [o, n]
    n += part.value.length
    if (!part.added) o += part.value.length
    return part.value.map((_, i) => (part.added || from + i === old.length - 1 || at + i === next.length - 1 ? next[at + i]! : old[from + i]!))
  }).join('\n')
}

function lineStats(before: Buffer | null, after: Buffer | null) {
  if (isBinary(before) || isBinary(after) || (before?.length ?? 0) + (after?.length ?? 0) > 1_500_000) return { added: 0, removed: 0 }
  let added = 0
  let removed = 0
  for (const part of diffLines(asText(before), asText(after))) {
    if (part.added) added += part.count ?? 0
    if (part.removed) removed += part.count ?? 0
  }
  return { added, removed }
}

/** Önce geçici dosyaya yazar, sonra yer değiştirir: yarım dosya kalmaz. */
function writeAtomic(target: string, data: Buffer) {
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const temp = path.join(path.dirname(target), `.trio-${randomBytes(6).toString('hex')}.tmp`)
  try {
    fs.writeFileSync(temp, data, { flag: 'wx' })
    for (let attempt = 0; ; attempt++) {
      try { fs.renameSync(temp, target); return } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(code ?? '')) throw error
        pause(40)
      }
    }
  } finally { fs.rmSync(temp, { force: true }) }
}

export class Checkpoints {
  readonly #db: Db
  readonly #bus: Bus
  readonly #projects: Projects
  readonly #dir: string

  constructor(db: Db, bus: Bus, projects: Projects, dir: string) {
    this.#db = db
    this.#bus = bus
    this.#projects = projects
    this.#dir = dir
  }

  #blob(hash: string) { return path.join(this.#dir, hash.slice(0, 2), hash) }
  #put(data: Buffer | null) {
    const hash = hashOf(data)
    if (hash && !fs.existsSync(this.#blob(hash))) writeAtomic(this.#blob(hash), gzipSync(data!))
    return hash
  }
  #read(hash: string | null) {
    if (!hash) return null
    const data = gunzipSync(fs.readFileSync(this.#blob(hash)))
    if (hashOf(data) !== hash) throw new Error('Geri dönüş kaydı bozuk.')
    return data
  }

  /** Daha önce uygulamadan geçmiş bir içerik; yoksa null. */
  known(hash: string) {
    try { return this.#read(hash) } catch { return null }
  }

  #file = (row: FileRow): CheckpointFile => ({
    id: row.id, path: row.path, action: row.action, status: row.status,
    added: row.added, removed: row.removed, beforeHash: row.before_hash, afterHash: row.after_hash
  })
  #map = (row: Row): Checkpoint => ({
    id: row.id, projectId: row.project_id, taskId: row.task_id, name: row.name, kind: row.kind, status: row.status, createdAt: row.created_at,
    files: this.#db.all<FileRow>('SELECT * FROM checkpoint_files WHERE checkpoint_id=? ORDER BY path', row.id).map(this.#file)
  })

  get(id: string) {
    const row = this.#db.get<Row>('SELECT * FROM checkpoints WHERE id=?', id)
    if (!row) throw new Error('Geri dönüş noktası bulunamadı.')
    return this.#map(row)
  }

  list(projectId: string, filter: { path?: string; taskId?: string; limit?: number } = {}) {
    return this.#db.all<Row>(
      `SELECT * FROM checkpoints c WHERE project_id=? AND (? IS NULL OR task_id=?)
       AND (? IS NULL OR EXISTS(SELECT 1 FROM checkpoint_files f WHERE f.checkpoint_id=c.id AND f.path=?))
       ORDER BY created_at DESC, rowid DESC LIMIT ?`,
      projectId, filter.taskId ?? null, filter.taskId ?? null, filter.path ?? null, filter.path ?? null, filter.limit ?? 100
    ).map(this.#map)
  }

  create(projectId: string, info: { taskId?: string | null; name: string; kind: Checkpoint['kind'] }, changes: Change[]) {
    const id = newId()
    const real = changes.filter(c => hashOf(c.before) !== hashOf(c.after))
    this.#db.tx(() => {
      this.#db.insert('checkpoints', { id, project_id: projectId, task_id: info.taskId ?? null, name: info.name, kind: info.kind, status: 'pending', created_at: Date.now() })
      for (const change of real) this.#db.insert('checkpoint_files', {
        checkpoint_id: id, path: change.path, action: change.before === null ? 'create' : change.after === null ? 'delete' : 'modify',
        status: change.stale ? 'conflict' : 'pending', before_hash: this.#put(change.before), after_hash: this.#put(change.after),
        ...lineStats(change.before, change.after)
      })
    })
    this.#bus.emit({ type: 'checkpoint', projectId })
    return this.get(id)
  }

  current(projectId: string, rel: string) {
    const target = resolveInside(this.#projects.get(projectId).path, rel)
    return fs.existsSync(target) ? fs.readFileSync(target) : null
  }

  #write(projectId: string, rel: string, data: Buffer | null) {
    const target = resolveInside(this.#projects.get(projectId).path, rel)
    if (data) writeAtomic(target, data)
    else fs.rmSync(target, { force: true })
  }

  #setFile(id: number, row: Partial<Record<'status' | 'before_hash' | 'after_hash', string | null>> & { added?: number; removed?: number }) {
    const keys = Object.keys(row)
    this.#db.run(`UPDATE checkpoint_files SET ${keys.map(k => `${k}=?`).join(',')} WHERE id=?`, ...Object.values(row), id)
  }

  #settle(id: string) {
    const files = this.get(id).files
    const has = (status: CheckpointFile['status']) => files.some(f => f.status === status)
    const status: Checkpoint['status'] = has('pending') ? 'pending'
      : has('applied') ? (files.every(f => f.status === 'applied') ? 'applied' : 'partial')
      : has('conflict') ? 'pending' : has('reverted') ? 'reverted' : files.length ? 'rejected' : 'applied'
    this.#db.update('checkpoints', id, { status })
    const checkpoint = this.get(id)
    this.#bus.emit({ type: 'checkpoint', projectId: checkpoint.projectId })
    return checkpoint
  }

  /**
   * Bekleyen dosyaları projeye yazar. Dosya bu arada değiştiyse önce çakışmasız birleştirmeyi dener,
   * olmazsa o dosyayı yazmadan "conflict" bırakır. Yazma yarıda kesilirse yazılanlar geri alınır.
   */
  apply(id: string, options: { paths?: string[]; force?: boolean } = {}) {
    const checkpoint = this.get(id)
    const { projectId } = checkpoint
    const targets = checkpoint.files.filter(f =>
      (f.status === 'pending' || (options.force && f.status === 'conflict')) && (!options.paths || options.paths.includes(f.path)))
    const ready: { file: CheckpointFile; before: Buffer | null; after: Buffer | null }[] = []
    for (const file of targets) {
      const now = this.current(projectId, file.path)
      const before = this.#read(file.beforeHash)
      const after = this.#read(file.afterHash)
      if (hashOf(now) === file.afterHash) { this.#setFile(file.id, { status: 'applied' }); continue }
      if (hashOf(now) === file.beforeHash) { ready.push({ file, before, after }); continue }
      const merged = now && before && after && !isBinary(now) && !isBinary(after)
        ? applyPatch(asText(now), structuredPatch('a', 'a', asText(before), asText(after)), { fuzzFactor: 0 }) : false
      if (merged === false && !options.force) { this.#setFile(file.id, { status: 'conflict' }); continue }
      const next = merged === false ? after : Buffer.from(merged)
      this.#setFile(file.id, { before_hash: this.#put(now), after_hash: this.#put(next), ...lineStats(now, next) })
      ready.push({ file, before: now, after: next })
    }
    this.#db.update('checkpoints', id, { status: 'applying' })
    const written: typeof ready = []
    try {
      for (const item of ready) {
        this.#write(projectId, item.file.path, item.after)
        written.push(item)
      }
    } catch (error) {
      for (const item of written.reverse()) this.#write(projectId, item.file.path, item.before)
      this.#settle(id)
      throw new Error(`Değişiklikler yazılamadı, dosyalar eski haline döndü. ${(error as Error).message}`)
    }
    this.#db.tx(() => { for (const item of ready) this.#setFile(item.file.id, { status: 'applied' }) })
    return this.#settle(id)
  }

  reject(id: string, paths?: string[]) {
    const checkpoint = this.get(id)
    this.#db.tx(() => {
      for (const file of checkpoint.files) {
        if ((file.status === 'pending' || file.status === 'conflict') && (!paths || paths.includes(file.path))) this.#setFile(file.id, { status: 'rejected' })
      }
    })
    return this.#settle(id)
  }

  /** Geri alma da bir geri dönüş noktasıdır, yani geri alınabilir. Sonraki düzenlemeler korunur. */
  revert(id: string, paths?: string[]) {
    const checkpoint = this.get(id)
    const changes: Change[] = []
    const conflicts: string[] = []
    const reverted: CheckpointFile[] = []
    for (const file of checkpoint.files) {
      if (file.status !== 'applied' || (paths && !paths.includes(file.path))) continue
      const now = this.current(checkpoint.projectId, file.path)
      const before = this.#read(file.beforeHash)
      const after = this.#read(file.afterHash)
      let next: Buffer | null | undefined = hashOf(now) === file.afterHash ? before : undefined
      if (next === undefined && hashOf(now) === file.beforeHash) { reverted.push(file); continue }
      if (next === undefined && now && before && after && !isBinary(now) && !isBinary(before)) {
        const merged = applyPatch(asText(now), structuredPatch('a', 'a', asText(after), asText(before)), { fuzzFactor: 0 })
        if (merged !== false) next = Buffer.from(merged)
      }
      if (next === undefined) { conflicts.push(file.path); continue }
      changes.push({ path: file.path, before: now, after: next })
      reverted.push(file)
    }
    let undo: Checkpoint | null = null
    if (changes.length) undo = this.apply(this.create(checkpoint.projectId, { taskId: checkpoint.taskId, name: `Geri alındı: ${checkpoint.name}`, kind: 'undo' }, changes).id)
    this.#db.tx(() => { for (const file of reverted) this.#setFile(file.id, { status: 'reverted' }) })
    this.#removeEmptyFolders(checkpoint, changes)
    this.#settle(id)
    return { undo, conflicts, reverted: reverted.map(f => f.path) }
  }

  #removeEmptyFolders(checkpoint: Checkpoint, changes: Change[]) {
    const root = this.#projects.get(checkpoint.projectId).path
    for (const change of changes.filter(c => c.after === null)) {
      let folder = path.dirname(path.join(root, change.path))
      while (folder.length > root.length && fs.existsSync(folder) && !fs.readdirSync(folder).length && fs.statSync(folder).birthtimeMs >= checkpoint.createdAt) {
        fs.rmdirSync(folder)
        folder = path.dirname(folder)
      }
    }
  }

  createEntry(projectId: string, rel: string, dir: boolean) {
    const clean = normalizeRel(rel)
    const target = resolveInside(this.#projects.get(projectId).path, clean)
    if (fs.existsSync(target)) throw new Error('Bu adda bir öğe zaten var.')
    if (dir) fs.mkdirSync(target, { recursive: true })
    else {
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, '', { flag: 'wx' })
    }
    return clean
  }

  renameEntry(projectId: string, from: string, to: string) {
    const source = resolveInside(this.#projects.get(projectId).path, normalizeRel(from))
    const clean = normalizeRel(to)
    const target = resolveInside(this.#projects.get(projectId).path, clean)
    if (!fs.existsSync(source)) throw new Error('Kaynak bulunamadı.')
    if (fs.existsSync(target) && source.toLowerCase() !== target.toLowerCase()) throw new Error('Bu adda bir öğe zaten var.')
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.renameSync(source, target)
    return clean
  }

  /** Kullanıcının elle kaydettiği dosya. Dosya dışarıda değiştiyse ezmez. */
  save(projectId: string, rel: string, content: string, expectedHash: string | null) {
    const before = this.current(projectId, rel)
    if (hashOf(before) !== expectedHash) throw new Error('Dosya dışarıda değişti. Yeniden yükle veya farkı incele.')
    const after = Buffer.from(keepLineEnds(asText(before), content))
    if (hashOf(after) !== expectedHash) this.apply(this.create(projectId, { name: `Elle düzenleme: ${path.posix.basename(rel)}`, kind: 'edit' }, [{ path: rel, before, after }]).id)
    return hashOf(after)!
  }

  #fileRow(fileId: number) {
    const row = this.#db.get<FileRow>('SELECT * FROM checkpoint_files WHERE id=?', fileId)
    if (!row) throw new Error('Dosya kaydı bulunamadı.')
    return row
  }

  diff(fileId: number): FileDiff {
    const row = this.#fileRow(fileId)
    const before = this.#read(row.before_hash)
    const after = this.#read(row.after_hash)
    const binary = isBinary(before) || isBinary(after)
    return {
      file: this.#file(row), binary, before: binary ? '' : asText(before), after: binary ? '' : asText(after),
      hunks: binary ? [] : structuredPatch('a', 'b', asText(before), asText(after), '', '', { context: 3 }).hunks
    }
  }

  /** Bekleyen dosyada yalnız seçilen bölümleri bırakır. */
  keepHunks(fileId: number, keep: number[]) {
    const row = this.#fileRow(fileId)
    if (row.status !== 'pending' && row.status !== 'conflict') throw new Error('Bu dosya zaten sonuçlandı.')
    const { before, after, hunks } = this.diff(fileId)
    const patch = structuredPatch('a', 'b', before, after, '', '', { context: 3 })
    patch.hunks = hunks.filter((_, i) => keep.includes(i))
    const next = patch.hunks.length ? applyPatch(before, patch, { fuzzFactor: 0 }) : before
    if (next === false) throw new Error('Seçilen bölümler birlikte uygulanamıyor.')
    if (!patch.hunks.length) this.#setFile(fileId, { status: 'rejected' })
    else {
      const data = Buffer.from(next)
      this.#setFile(fileId, { after_hash: this.#put(data), ...lineStats(Buffer.from(before), data) })
    }
    return this.#settle(row.checkpoint_id)
  }

  rename(id: string, name: string) {
    this.#db.update('checkpoints', id, { name })
    this.#bus.emit({ type: 'checkpoint', projectId: this.get(id).projectId })
  }

  /** Yazma sırasında kapanan uygulama: yazılmış dosyalar eski haline döner, nokta "bekliyor" kalır. */
  recover() {
    const broken = this.#db.all<Row>("SELECT * FROM checkpoints WHERE status='applying'").map(this.#map)
    for (const checkpoint of broken) {
      for (const file of checkpoint.files) {
        if (file.status !== 'pending') continue
        try {
          if (hashOf(this.current(checkpoint.projectId, file.path)) === file.afterHash) this.#write(checkpoint.projectId, file.path, this.#read(file.beforeHash))
        } catch { this.#setFile(file.id, { status: 'conflict' }) }
      }
      this.#settle(checkpoint.id)
    }
    return broken.map(c => c.id)
  }

  usage() {
    let bytes = 0
    let count = 0
    for (const entry of fs.existsSync(this.#dir) ? fs.readdirSync(this.#dir, { recursive: true, withFileTypes: true }) : []) {
      if (!entry.isFile()) continue
      bytes += fs.statSync(path.join(entry.parentPath, entry.name)).size
      count++
    }
    return { bytes, blobs: count, checkpoints: this.#db.get<{ n: number }>('SELECT count(*) n FROM checkpoints')!.n }
  }

  /** Bekleyen noktalar yaşına bakılmadan korunur. */
  cleanup(days: number) {
    this.#db.run("DELETE FROM checkpoints WHERE created_at<? AND status NOT IN ('pending','applying')", Date.now() - days * 86_400_000)
    const used = new Set(this.#db.all<{ h: string | null }>('SELECT before_hash h FROM checkpoint_files UNION SELECT after_hash FROM checkpoint_files').map(r => r.h))
    for (const entry of fs.existsSync(this.#dir) ? fs.readdirSync(this.#dir, { recursive: true, withFileTypes: true }) : []) {
      if (entry.isFile() && !used.has(entry.name)) fs.rmSync(path.join(entry.parentPath, entry.name), { force: true })
    }
    return this.usage()
  }
}
