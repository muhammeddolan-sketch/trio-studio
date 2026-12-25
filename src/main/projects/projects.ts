import fs from 'node:fs'
import path from 'node:path'
import type { Project, ProjectSettings } from '../../shared/types/domain.ts'
import { newId, parse, type Db } from '../database/db.ts'
import type { Bus } from '../services/bus.ts'
import { checkName, checkRoot } from './safety.ts'

interface Row {
  id: string; name: string; path: string; favorite: number; archived_at: number | null
  created_at: number; opened_at: number; settings: string
}

const defaults: ProjectSettings = { excludes: [], verify: [], obsidianPage: null, autonomy: 'inherit' }

function readSettings(raw: string): ProjectSettings {
  type Saved = Omit<Partial<ProjectSettings>, 'autonomy'> & { autonomy?: ProjectSettings['autonomy'] | 'trusted' }
  const { autonomy, ...settings } = parse<Saved | null>(raw, {}) ?? {}
  return { ...defaults, ...settings, autonomy: autonomy === 'trusted' ? 'limited' : autonomy ?? defaults.autonomy }
}

export class Projects {
  readonly #db: Db
  readonly #bus: Bus
  constructor(db: Db, bus: Bus) { this.#db = db; this.#bus = bus }

  #map = (row: Row): Project => ({
    id: row.id, name: row.name, path: row.path, favorite: !!row.favorite, archivedAt: row.archived_at,
    createdAt: row.created_at, openedAt: row.opened_at, missing: !fs.existsSync(row.path),
    settings: readSettings(row.settings)
  })
  #changed() { this.#bus.emit({ type: 'projects' }) }

  list() {
    return this.#db.all<Row>('SELECT * FROM projects ORDER BY favorite DESC, opened_at DESC').map(this.#map)
  }

  get(id: string) {
    const row = this.#db.get<Row>('SELECT * FROM projects WHERE id=?', id)
    if (!row) throw new Error('Proje bulunamadı.')
    return this.#map(row)
  }

  /** Klasörü ekler; daha önce eklenmişse (arşivde olsa da) aynı kaydı açar. */
  add(folder: string, openedAt = Date.now()) {
    const root = checkRoot(folder)
    const existing = this.#db.get<Row>('SELECT * FROM projects WHERE path_key=?', root.toLowerCase())
    if (existing) this.#db.update('projects', existing.id, { archived_at: null, opened_at: openedAt })
    const id = existing?.id ?? newId()
    if (!existing) this.#db.insert('projects', {
      id, name: path.basename(root), path: root, path_key: root.toLowerCase(), created_at: Date.now(), opened_at: openedAt
    })
    this.#changed()
    return this.get(id)
  }

  create(parent: string, name: string) {
    const folder = path.join(fs.realpathSync.native(parent), checkName(name.trim()))
    if (fs.existsSync(folder)) throw new Error('Bu adda bir klasör zaten var.')
    fs.mkdirSync(folder)
    return this.add(folder)
  }

  open(id: string) {
    this.#db.update('projects', id, { opened_at: Date.now() })
    this.#changed()
    return this.get(id)
  }

  update(id: string, patch: { name?: string; favorite?: boolean; settings?: Partial<ProjectSettings> }) {
    const project = this.get(id)
    if (patch.name !== undefined) {
      const name = patch.name.trim()
      if (!name) throw new Error('Proje adı boş olamaz.')
      this.#db.update('projects', id, { name })
    }
    if (patch.favorite !== undefined) this.#db.update('projects', id, { favorite: Number(patch.favorite) })
    if (patch.settings) this.#db.update('projects', id, { settings: JSON.stringify({ ...project.settings, ...patch.settings }) })
    this.#changed()
    return this.get(id)
  }

  archive(id: string) {
    this.#db.update('projects', id, { archived_at: Date.now() })
    this.#changed()
  }

  restore(id: string) {
    this.#db.update('projects', id, { archived_at: null })
    this.#changed()
  }

  relink(id: string, folder: string) {
    const root = checkRoot(folder)
    const other = this.#db.get<Row>('SELECT * FROM projects WHERE path_key=? AND id<>?', root.toLowerCase(), id)
    if (other) throw new Error(`Bu klasör "${other.name}" projesine bağlı.`)
    const { settings } = this.get(id)
    if (settings.autonomy === 'full' || settings.autonomy === 'limited') settings.autonomy = 'inherit'
    this.#db.update('projects', id, { path: root, path_key: root.toLowerCase(), settings: JSON.stringify(settings) })
    this.#changed()
    return this.get(id)
  }

  /** Yalnızca Trio kayıtlarını siler. Diskteki proje dosyalarına dokunmaz. */
  remove(id: string) {
    const project = this.get(id)
    if (!project.archivedAt) throw new Error('Kalıcı silme yalnızca arşivdeki projede yapılabilir.')
    this.#db.tx(() => {
      this.#db.run('DELETE FROM messages_fts WHERE rowid IN (SELECT m.seq FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.project_id=?)', id)
      this.#db.run('DELETE FROM memories_fts WHERE rowid IN (SELECT seq FROM memories WHERE project_id=?)', id)
      this.#db.run('DELETE FROM projects WHERE id=?', id)
    })
    this.#changed()
  }

  /** v0.2 kayıtlarını taşır. Eksik klasör de taşınır ki kullanıcı yeniden bağlayabilsin. */
  importLegacy(folders: string[]) {
    let count = 0
    const now = Date.now()
    folders.forEach((folder, i) => {
      if (typeof folder !== 'string' || !path.isAbsolute(folder)) return
      const key = folder.toLowerCase()
      if (this.#db.get('SELECT 1 FROM projects WHERE path_key=?', key)) return
      this.#db.insert('projects', { id: newId(), name: path.basename(folder), path: folder, path_key: key, created_at: now, opened_at: now - i })
      count++
    })
    if (count) this.#changed()
    return count
  }
}
