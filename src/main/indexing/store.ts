import fs from 'node:fs'
import path from 'node:path'
import type { SelectedFile } from '../../shared/types/domain.ts'
import { fold, keywords, splitIdentifiers, stem, words } from '../../shared/text.ts'
import { Db } from '../database/db.ts'
import { hasSecretContent, textFile } from '../projects/safety.ts'
import { walk } from '../projects/walk.ts'
import { extractImports, extractSymbols } from './extract.ts'
import { translate } from './synonyms.ts'

const version = 3
const schema = `
CREATE TABLE files(id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, folded TEXT NOT NULL, size INTEGER NOT NULL, mtime REAL NOT NULL, has_text INTEGER NOT NULL);
CREATE TABLE symbols(file_id INTEGER NOT NULL, name TEXT NOT NULL, folded TEXT NOT NULL, kind TEXT NOT NULL, line INTEGER NOT NULL);
CREATE INDEX symbols_file ON symbols(file_id);
CREATE INDEX symbols_folded ON symbols(folded);
CREATE TABLE imports(file_id INTEGER NOT NULL, target TEXT NOT NULL, PRIMARY KEY(file_id, target)) WITHOUT ROWID;
CREATE INDEX imports_target ON imports(target);
CREATE VIRTUAL TABLE body USING fts5(path, symbols, content, content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 2');
PRAGMA user_version=${version};`

export interface IndexResult { files: number; indexed: number; truncated: boolean; changed: number }

/** Proje başına ayrı dosya: bir projenin dizini başka projenin sorgusunda açılamaz. */
export class IndexStore {
  readonly #db: Db
  constructor(file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    let db: Db | null = null
    try {
      db = new Db(file)
      const current = db.get<{ user_version: number }>('PRAGMA user_version')!.user_version
      if (current !== 0 && current !== version) throw new Error('eski biçim')
      if (current === 0) db.tx(() => db!.raw.exec(schema))
    } catch {
      // Dizin yeniden üretilebilir; bozuksa silinip baştan kurulur.
      db?.close()
      for (const s of ['', '-wal', '-shm']) fs.rmSync(file + s, { force: true })
      db = new Db(file)
      db.tx(() => db!.raw.exec(schema))
    }
    this.#db = db
  }
  close() { this.#db.close() }

  async update(root: string, options: { excludes: string[]; maxFileKb: number }): Promise<IndexResult> {
    const { entries, truncated } = await walk(root, { excludes: options.excludes })
    const known = new Map(this.#db.all<{ id: number; path: string; size: number; mtime: number }>('SELECT id,path,size,mtime FROM files').map(f => [f.path, f]))
    const paths = new Set(entries.map(e => e.path))
    const stale = entries.filter(e => { const k = known.get(e.path); return !k || k.size !== e.size || k.mtime !== e.mtimeMs })
    const removed = [...known.values()].filter(k => !paths.has(k.path))
    const drop = (id: number) => {
      this.#db.run('DELETE FROM body WHERE rowid=?', id)
      this.#db.run('DELETE FROM symbols WHERE file_id=?', id)
      this.#db.run('DELETE FROM imports WHERE file_id=?', id)
    }
    this.#db.tx(() => { for (const file of removed) { drop(file.id); this.#db.run('DELETE FROM files WHERE id=?', file.id) } })
    for (let i = 0; i < stale.length; i += 100) {
      this.#db.tx(() => {
        for (const entry of stale.slice(i, i + 100)) {
          let content: string | null = null
          if (textFile.test(entry.path) && entry.size <= options.maxFileKb * 1024) {
            try {
              const data = fs.readFileSync(path.join(root, entry.path))
              const text = data.includes(0) ? null : data.toString('utf8')
              content = text !== null && !hasSecretContent(text) ? text : null
            } catch { continue }
          }
          const old = known.get(entry.path)
          if (old) drop(old.id)
          const row = { path: entry.path, folded: fold(splitIdentifiers(entry.path)), size: entry.size, mtime: entry.mtimeMs, has_text: Number(content !== null) }
          let id = old?.id
          if (id) this.#db.run('UPDATE files SET size=?, mtime=?, has_text=? WHERE id=?', row.size, row.mtime, row.has_text, id)
          else id = this.#db.insert('files', row)
          const symbols = content ? extractSymbols(entry.path, content) : []
          for (const s of symbols) this.#db.insert('symbols', { file_id: id, name: s.name, folded: words(s.name).join(' '), kind: s.kind, line: s.line })
          if (content) for (const target of extractImports(entry.path, content, p => paths.has(p))) this.#db.insert('imports', { file_id: id, target })
          this.#db.insert('body', { rowid: id, path: row.folded, symbols: symbols.map(s => words(s.name).join(' ')).join(' '), content: content ? fold(splitIdentifiers(content)) : '' })
        }
      })
      await new Promise(resolve => setImmediate(resolve))
    }
    const count = this.#db.get<{ files: number; texts: number }>('SELECT count(*) files, coalesce(sum(has_text),0) texts FROM files')!
    return { files: count.files, indexed: count.texts, truncated, changed: stale.length + removed.length }
  }

  search(query: string, limit = 60) {
    const parts = words(query)
    if (!parts.length) return []
    const where = parts.map(() => 'folded LIKE ?').join(' AND ')
    const rows = this.#db.all<{ path: string; size: number }>(`SELECT path,size FROM files WHERE ${where} ORDER BY length(path) LIMIT 400`, ...parts.map(p => `%${p}%`))
    const base = (p: string) => fold(path.posix.basename(p))
    return rows.sort((a, b) => Number(base(b.path).startsWith(parts[0]!)) - Number(base(a.path).startsWith(parts[0]!)) || a.path.length - b.path.length).slice(0, limit)
  }

  symbols(query: string, limit = 40) {
    const parts = words(query)
    return parts.length ? this.#db.all<{ path: string; name: string; kind: string; line: number }>(
      `SELECT f.path,s.name,s.kind,s.line FROM symbols s JOIN files f ON f.id=s.file_id WHERE ${parts.map(() => 's.folded LIKE ?').join(' AND ')} ORDER BY length(s.name) LIMIT ?`, ...parts.map(p => `%${p}%`), limit) : []
  }

  /** İstekle ilgili dosyaları gerekçesiyle sıralar. Yol ve simge adı, gövdedeki geçişten değerlidir. */
  rank(request: string, options: { limit: number; recent?: string[]; pinned?: string[]; excluded?: string[] }): SelectedFile[] {
    const terms = keywords(request).slice(0, 24).map(word => ({ word, forms: [...new Set([stem(word), ...translate(word)])] }))
    const files = new Map(this.#db.all<{ id: number; path: string; folded: string; size: number }>('SELECT id,path,folded,size FROM files').map(f => [f.id, f]))
    const byPath = new Map([...files.values()].map(f => [f.path, f]))
    const scores = new Map<string, { score: number; why: Map<string, number> }>()
    const add = (p: string, score: number, why: string) => {
      const s = scores.get(p) ?? { score: 0, why: new Map() }
      s.score += score
      s.why.set(why, (s.why.get(why) ?? 0) + score)
      scores.set(p, s)
    }
    const all = [...new Set(terms.flatMap(t => t.forms))]
    if (all.length) {
      const match = all.map(w => `"${w}"*`).join(' OR ')
      const hits = this.#db.all<{ rowid: number; rank: number }>('SELECT rowid, bm25(body, 12, 6, 1) rank FROM body WHERE body MATCH ? ORDER BY rank LIMIT 150', match)
      const best = Math.max(...hits.map(h => -h.rank), 1e-9)
      for (const hit of hits) add(files.get(hit.rowid)!.path, 6 * (-hit.rank / best), 'içerik')
      for (const file of files.values()) {
        const parts = file.folded.match(/[\p{L}\p{N}]+/gu) ?? []
        const matched = terms.filter(t => t.forms.some(f => parts.some(p => p === f || (f.length > 3 && p.startsWith(f)))))
        if (matched.length) add(file.path, matched.length * 4, `ad: ${matched.map(m => m.word).join(', ')}`)
      }
      for (const { word, forms } of terms) {
        const rows = this.#db.all<{ file_id: number; name: string }>(`SELECT file_id, min(name) name FROM symbols WHERE ${forms.map(() => "(' '||folded) LIKE ?").join(' OR ')} GROUP BY file_id LIMIT 200`, ...forms.map(f => `% ${f}%`))
        for (const row of rows) add(files.get(row.file_id)!.path, 1.5, `simge: ${row.name || word}`)
      }
    }
    for (const word of request.match(/[\w./-]+\.\w{1,6}\b/g) ?? []) {
      for (const p of byPath.keys()) if (p === word || p.endsWith('/' + word)) add(p, 30, 'istekte adı geçiyor')
    }
    // Biçim dosyası bileşenden, sınama dosyası asıl dosyadan önce gelmesin.
    for (const [p, s] of scores) {
      if (/(^|[./_-])(test|spec|__tests__|mock)/i.test(p) && !/test|spec/.test(request)) s.score *= 0.4
      if (/\.(lock|log|map|snap|min\.(js|css))$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|changelog\.md)$/i.test(p)) s.score *= 0.05
      if (/\.(md|txt|json|ya?ml|svg|csv)$/i.test(p)) s.score *= 0.5
    }
    const leaders = [...scores].sort((a, b) => b[1].score - a[1].score).slice(0, 5)
    const linked = new Map<string, string>()
    for (const [p, s] of leaders) {
      const file = byPath.get(p)!
      for (const { target } of this.#db.all<{ target: string }>('SELECT target FROM imports WHERE file_id=?', file.id)) {
        linked.set(target, p)
        add(target, s.score * 0.3, `${path.posix.basename(p)} kullanıyor`)
      }
      for (const { file_id } of this.#db.all<{ file_id: number }>('SELECT file_id FROM imports WHERE target=? LIMIT 12', p)) add(files.get(file_id)!.path, s.score * 0.2, `${path.posix.basename(p)} dosyasını kullanıyor`)
    }
    for (const p of options.recent ?? []) if (byPath.has(p) && (scores.has(p) || !all.length)) add(p, 1.5, 'yeni değişti')
    const excluded = new Set(options.excluded)
    const pinned = (options.pinned ?? []).map((p): SelectedFile => ({ path: p, score: 100, reason: 'elle eklendi', size: byPath.get(p)?.size ?? 0, pinned: true }))
    const top = leaders[0]?.[1].score ?? 0
    const enough = (p: string) => (scores.get(p)?.score ?? 0) >= Math.max(1.5, top * 0.22)
    // Seçilen sayfanın stil dosyası ve betiği, istekte hiç geçmese de işin parçasıdır.
    const picked = [...scores].filter(([p]) => !excluded.has(p) && !options.pinned?.includes(p) && (enough(p) || (linked.has(p) && enough(linked.get(p)!))))
      .sort((a, b) => b[1].score - a[1].score || a[0].length - b[0].length).slice(0, Math.max(0, options.limit - pinned.length))
      .map(([p, s]): SelectedFile => ({ path: p, score: Math.round(s.score * 10) / 10, reason: [...s.why].sort((a, b) => b[1] - a[1])[0]![0], size: byPath.get(p)!.size, pinned: false }))
    return [...pinned, ...picked]
  }
}

/** Büyük dosyanın yalnız ilgili bölümlerini bırakır; satır numaraları korunur. */
export function sections(content: string, request: string, budget: number) {
  if (content.length <= budget) return content
  const forms = [...new Set(keywords(request).flatMap(w => [stem(w), ...translate(w)]))]
  const lines = content.split('\n')
  const size = 30
  const windows = Array.from({ length: Math.ceil(lines.length / size) }, (_, i) => {
    const text = lines.slice(i * size, (i + 1) * size).join('\n')
    const folded = ' ' + words(text).join(' ')
    return { i, length: text.length + 40, score: forms.reduce((n, f) => n + (folded.includes(' ' + f) ? 1 : 0), 0) + (i === 0 ? 0.5 : 0) }
  })
  let left = budget
  const keep = new Set<number>()
  for (const w of [...windows].sort((a, b) => b.score - a.score || a.i - b.i)) if (w.length <= left) { keep.add(w.i); left -= w.length }
  let last = -1
  return [...keep].sort((a, b) => a - b).map(i => {
    const gap = i !== last + 1 ? `… (${(last + 1) * size + 1}–${i * size}. satırlar atlandı)\n` : ''
    last = i
    return gap + lines.slice(i * size, (i + 1) * size).join('\n')
  }).join('\n') + (last < windows.length - 1 ? `\n… (${(last + 1) * size + 1}. satırdan sonrası atlandı)` : '')
}
