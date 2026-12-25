import fs from 'node:fs'
import path from 'node:path'
import type { FileContent, FileEntry } from '../../shared/types/domain.ts'
import { hashOf, type Checkpoints } from '../checkpoints/checkpoints.ts'
import type { Bus } from '../services/bus.ts'
import type { Projects } from './projects.ts'
import { ignoredDirs, isSecret, normalizeRel, resolveInside } from './safety.ts'

const collator = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' })
const maxEditable = 2_000_000

export class Files {
  readonly #projects: Projects
  readonly #checkpoints: Checkpoints
  readonly #bus: Bus
  readonly #trash: (file: string) => Promise<void>

  constructor(projects: Projects, checkpoints: Checkpoints, bus: Bus, trash: (file: string) => Promise<void>) {
    this.#projects = projects
    this.#checkpoints = checkpoints
    this.#bus = bus
    this.#trash = trash
  }

  absolute(projectId: string, rel: string) {
    const root = this.#projects.get(projectId).path
    return rel === '' ? root : resolveInside(root, rel)
  }

  list(projectId: string, dir: string): FileEntry[] {
    const folder = this.absolute(projectId, dir)
    return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry): FileEntry[] => {
      const isDir = entry.isDirectory()
      if (entry.isSymbolicLink() || (!isDir && !entry.isFile()) || (isDir && ignoredDirs.has(entry.name.toLowerCase())) || /^\.trio-\w+\.tmp$/.test(entry.name)) return []
      const rel = dir ? `${dir}/${entry.name}` : entry.name
      const size = isDir ? 0 : fs.statSync(path.join(folder, entry.name), { throwIfNoEntry: false })?.size ?? 0
      return [{ path: rel, name: entry.name, dir: isDir, size, secret: !isDir && isSecret(rel) }]
    }).sort((a, b) => Number(b.dir) - Number(a.dir) || collator.compare(a.name, b.name))
  }

  read(projectId: string, path: string): FileContent {
    const rel = normalizeRel(path)
    if (isSecret(rel)) throw new Error('Gizli dosya. Açılmaz ve asistanlara gönderilmez.')
    const file = this.absolute(projectId, rel)
    const stat = fs.statSync(file, { throwIfNoEntry: false })
    if (!stat?.isFile()) throw new Error('Dosya bulunamadı.')
    const data = stat.size > maxEditable ? Buffer.alloc(0) : fs.readFileSync(file)
    const base = { path: rel, size: stat.size, hash: hashOf(data)! }
    if (stat.size > maxEditable) return { ...base, content: '', readonly: 'Dosya 2 MB sınırını geçiyor.' }
    try {
      if (data.includes(0)) throw new Error()
      return { ...base, content: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data), readonly: null }
    } catch { return { ...base, content: '', readonly: 'İkili dosya önizlenemiyor.' } }
  }

  write(projectId: string, rel: string, content: string, hash: string) {
    const next = this.#checkpoints.save(projectId, normalizeRel(rel), content, hash)
    this.#touched(projectId, rel)
    return next
  }

  create(projectId: string, rel: string, dir: boolean) {
    const clean = normalizeRel(rel)
    const target = this.absolute(projectId, clean)
    if (fs.existsSync(target)) throw new Error('Bu adda bir öğe zaten var.')
    if (dir) fs.mkdirSync(target, { recursive: true })
    else {
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, '', { flag: 'wx' })
    }
    this.#touched(projectId, clean)
    return clean
  }

  rename(projectId: string, from: string, to: string) {
    const source = this.absolute(projectId, from)
    const clean = normalizeRel(to)
    const target = this.absolute(projectId, clean)
    if (!fs.existsSync(source)) throw new Error('Kaynak bulunamadı.')
    if (fs.existsSync(target) && source.toLowerCase() !== target.toLowerCase()) throw new Error('Bu adda bir öğe zaten var.')
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.renameSync(source, target)
    this.#touched(projectId, from, clean)
    return clean
  }

  /** Geri Dönüşüm Kutusu'na taşır. */
  async remove(projectId: string, rel: string) {
    await this.#trash(this.absolute(projectId, normalizeRel(rel)))
    this.#touched(projectId, rel)
  }

  #touched(projectId: string, ...paths: string[]) {
    this.#bus.emit({ type: 'files', projectId, dirs: [...new Set(paths.map(p => (p.includes('/') ? path.posix.dirname(p) : '')))] })
  }
}
