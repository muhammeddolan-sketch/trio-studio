import type { Memory, MemoryCategory } from '../../shared/types/domain.ts'
import { fold, oneLine } from '../../shared/text.ts'
import { newId, parse, type Db } from '../database/db.ts'
import type { Bus } from '../services/bus.ts'
import { matchAll, matchAny } from '../services/conversations.ts'

interface Row {
  seq: number; id: string; project_id: string; category: MemoryCategory; content: string; source: Memory['source']; source_ref: string | null
  files: string; importance: 1 | 2 | 3; pinned: number; status: Memory['status']; created_at: number; updated_at: number
}

export const categories: MemoryCategory[] = ['purpose', 'architecture', 'stack', 'design', 'standards', 'preference', 'decision', 'fix', 'issue', 'todo', 'summary']

export class MemoryStore {
  readonly #db: Db
  readonly #bus: Bus
  constructor(db: Db, bus: Bus) { this.#db = db; this.#bus = bus }

  #map = (r: Row): Memory => ({
    id: r.id, projectId: r.project_id, category: r.category, content: r.content, source: r.source, sourceRef: r.source_ref,
    files: parse<string[]>(r.files, []), importance: r.importance, pinned: !!r.pinned, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at
  })

  list(projectId: string, query = '') {
    const match = matchAll(query)
    const rows = match
      ? this.#db.all<Row>('SELECT m.* FROM memories_fts f JOIN memories m ON m.seq=f.rowid WHERE memories_fts MATCH ? AND m.project_id=? ORDER BY bm25(memories_fts)', match, projectId)
      : this.#db.all<Row>("SELECT * FROM memories WHERE project_id=? ORDER BY status='suggested' DESC, pinned DESC, updated_at DESC", projectId)
    return rows.map(this.#map)
  }

  get(id: string) {
    const row = this.#db.get<Row>('SELECT * FROM memories WHERE id=?', id)
    if (!row) throw new Error('Hafıza kaydı bulunamadı.')
    return this.#map(row)
  }

  /** Aynı içerik ikinci kez eklenmez; var olan kaydın tarihi tazelenir. */
  add(projectId: string, input: { category: MemoryCategory; content: string; source: Memory['source'] } & Partial<Pick<Memory, 'sourceRef' | 'files' | 'importance' | 'pinned' | 'status'>>) {
    const content = input.content.trim()
    if (!content) throw new Error('Hafıza kaydı boş olamaz.')
    const now = Date.now()
    const same = this.#db.all<Row>('SELECT * FROM memories WHERE project_id=? AND category=?', projectId, input.category)
      .find(r => oneLine(fold(r.content)) === oneLine(fold(content)))
    if (same) {
      this.#db.update('memories', same.id, { updated_at: now })
      return this.get(same.id)
    }
    const id = newId()
    this.#db.tx(() => {
      const seq = this.#db.insert('memories', {
        id, project_id: projectId, category: input.category, content, source: input.source, source_ref: input.sourceRef ?? null,
        files: JSON.stringify(input.files ?? []), importance: input.importance ?? 2, pinned: Number(input.pinned ?? false),
        status: input.status ?? 'active', created_at: now, updated_at: now
      })
      this.#db.run('INSERT INTO memories_fts(rowid,body) VALUES(?,?)', seq, fold(content))
    })
    this.#bus.emit({ type: 'memories', projectId })
    return this.get(id)
  }

  update(id: string, patch: Partial<Pick<Memory, 'category' | 'content' | 'importance' | 'pinned' | 'status' | 'files'>>) {
    const row = this.#db.get<Row>('SELECT * FROM memories WHERE id=?', id)
    if (!row) throw new Error('Hafıza kaydı bulunamadı.')
    if (patch.content !== undefined && !patch.content.trim()) throw new Error('Hafıza kaydı boş olamaz.')
    this.#db.tx(() => {
      this.#db.update('memories', id, {
        ...(patch.category ? { category: patch.category } : {}), ...(patch.content !== undefined ? { content: patch.content.trim() } : {}),
        ...(patch.importance ? { importance: patch.importance } : {}), ...(patch.pinned !== undefined ? { pinned: Number(patch.pinned) } : {}),
        ...(patch.status ? { status: patch.status } : {}), ...(patch.files ? { files: JSON.stringify(patch.files) } : {}), updated_at: Date.now()
      })
      if (patch.content !== undefined) {
        this.#db.run('DELETE FROM memories_fts WHERE rowid=?', row.seq)
        this.#db.run('INSERT INTO memories_fts(rowid,body) VALUES(?,?)', row.seq, fold(patch.content))
      }
    })
    this.#bus.emit({ type: 'memories', projectId: row.project_id })
    return this.get(id)
  }

  remove(id: string) {
    const row = this.#db.get<Row>('SELECT * FROM memories WHERE id=?', id)
    if (!row) return
    this.#db.tx(() => {
      this.#db.run('DELETE FROM memories_fts WHERE rowid=?', row.seq)
      this.#db.run('DELETE FROM memories WHERE id=?', id)
    })
    this.#bus.emit({ type: 'memories', projectId: row.project_id })
  }

  /** Kendiliğinden yazılan görev özetleri birikmesin; sabitlenenler kalır. */
  trimSummaries(projectId: string, keep: number) {
    for (const { id } of this.#db.all<{ id: string }>("SELECT id FROM memories WHERE project_id=? AND category='summary' AND source='auto' AND pinned=0 ORDER BY created_at DESC, seq DESC LIMIT -1 OFFSET ?", projectId, keep)) this.remove(id)
  }

  /** Göreve uyan kayıtlar: önce sabitlenenler, sonra önemli ve konuyla eşleşenler. */
  relevant(projectId: string, text: string, limit: number) {
    if (!limit) return []
    const active = this.#db.all<Row>("SELECT * FROM memories WHERE project_id=? AND status='active'", projectId)
    const match = matchAny(text)
    const ranks = new Map(match ? this.#db.all<{ rowid: number }>(
      'SELECT f.rowid FROM memories_fts f JOIN memories m ON m.seq=f.rowid WHERE memories_fts MATCH ? AND m.project_id=? ORDER BY bm25(memories_fts) LIMIT 40', match, projectId
    ).map((r, i) => [r.rowid, i]) : [])
    const score = (r: Row) => (r.pinned ? 100 : 0) + (ranks.has(r.seq) ? 10 - ranks.get(r.seq)! * 0.2 : 0)
      + (r.importance - 2) * 3 + (['purpose', 'stack', 'preference', 'standards'].includes(r.category) ? 2 : 0) - (r.category === 'summary' ? 2 : 0)
    return active.map(r => ({ r, s: score(r) })).filter(x => x.s > 1).sort((a, b) => b.s - a.s || b.r.updated_at - a.r.updated_at).slice(0, limit).map(x => this.#map(x.r))
  }
}
