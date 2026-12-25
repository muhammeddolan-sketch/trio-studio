import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Project } from '../../shared/types/domain.ts'
import { clip, fold, keywords, oneLine } from '../../shared/text.ts'
import { newId, type Db } from '../database/db.ts'
import type { Permissions } from '../permissions/permissions.ts'
import { hasSecretContent } from '../projects/safety.ts'
import type { Bus } from '../services/bus.ts'
import type { SettingsService } from '../services/settings.ts'

export type NoteKind = 'decision' | 'measurement' | 'status' | 'next'
export interface NotePage { name: string; file: string; status: string; next: string }
export interface NoteRecord {
  id: string; projectId: string; kind: NoteKind; page: string; content: string
  status: 'pending' | 'written' | 'rejected' | 'failed'; error: string | null; createdAt: number; writtenAt: number | null
}

const sectionNames: Record<'decision' | 'measurement', { find: RegExp; create: string }> = {
  decision: { find: /^##\s+.*karar/i, create: '## Kararlar' },
  measurement: { find: /^##\s+.*ölçüm/i, create: '## Ölçüm' }
}
const statusLimit = 240
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** Kasa kuralı: Kayıt ve proje sayfasına düz metin yazılır; bağ kurmak dal kurallarını bozabilir. */
export function plainNote(text: string, max = 600) {
  if (/```|~~~/.test(text)) throw new Error('Kasaya kod yazılmaz. Kararı veya ölçümü cümleyle anlat.')
  if (hasSecretContent(text)) throw new Error('Metinde anahtar veya parola görünüyor.')
  const clean = oneLine(text.replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, alias?: string) => alias ?? target)).replace(/^[#>\-*\s]+/, '')
  if (!clean) throw new Error('Not boş olamaz.')
  if (clean.length > max) throw new Error(`Not en çok ${max} karakter olabilir (${clean.length}).`)
  return clean
}

const eolOf = (text: string) => ((text.match(/\r\n/g)?.length ?? 0) * 2 > (text.match(/\n/g)?.length ?? 0) ? '\r\n' : '\n')
const quote = (value: string) => `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`

/** Durum kutusunu, frontmatter'ı ve ilgili bölümü birlikte günceller. */
export function updatePage(text: string, note: { kind: NoteKind; content: string }, date = today()) {
  const eol = eolOf(text)
  const lines = text.split('\n').map(l => l.replace(/\r$/, ''))
  const ends = text.split('\n').map(l => l.endsWith('\r'))
  const insert = (at: number, ...added: string[]) => { lines.splice(at, 0, ...added); ends.splice(at, 0, ...added.map(() => eol === '\r\n')) }
  const close = lines[0] === '---' ? lines.indexOf('---', 1) : -1
  if (close < 0 || !lines.slice(0, close).some(l => /^tip:\s*proje\s*$/.test(l))) throw new Error('Sayfa bir proje sayfası değil (tip: proje yok).')
  const front = (key: string, value: string) => {
    const at = lines.findIndex((l, i) => i > 0 && i < close && l.startsWith(`${key}:`))
    if (at >= 0) lines[at] = `${key}: ${value}`
  }
  front('guncellendi', date)
  if (note.kind === 'next') front('sonraki', quote(note.content))

  if (note.kind === 'status' || note.kind === 'next') {
    const label = note.kind === 'status' ? 'Şu an' : 'Sıradaki'
    const box = lines.findIndex(l => /^>\s*\[!summary\].*Durum/.test(l))
    if (box < 0) throw new Error('Sayfada Durum kutusu yok.')
    let end = box + 1
    while (end < lines.length && lines[end]!.startsWith('>')) end++
    const at = lines.findIndex((l, i) => i > box && i < end && l.startsWith(`> **${label}`))
    if (at >= 0) lines[at] = lines[at]!.replace(/^(> \*\*[^*]+\*\*(?:\s*·)?)[\s\S]*$/, (_, head: string) => `${head} ${note.content}`)
    else if (end - box - 1 >= 4) throw new Error('Durum kutusu dolu ve standart biçimde değil. Sayfayı elle düzelt.')
    else insert(note.kind === 'status' ? box + 1 : end, `> **${label}:** ${note.content}`)
    const title = lines[box]!
    if (/—\s*\d/.test(title)) lines[box] = title.replace(/—.*$/, `— ${new Date(date + 'T12:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })}`)
  } else {
    const { find, create } = sectionNames[note.kind]
    const entry = `${date} ${note.content}`
    let at = lines.findIndex(l => find.test(l))
    if (at < 0) {
      while (lines.length && !lines.at(-1)!.trim()) { lines.pop(); ends.pop() }
      insert(lines.length, '', create, entry, '')
    } else {
      let end = at + 1
      while (end < lines.length && !/^##?\s/.test(lines[end]!)) end++
      while (end > at + 1 && !lines[end - 1]!.trim()) end--
      insert(end, ...(end === at + 1 ? [] : ['']), entry)
    }
  }
  return lines.map((l, i) => l + (i < lines.length - 1 ? (ends[i] ? '\r\n' : '\n') : '')).join('')
}

export class Obsidian {
  readonly #db: Db
  readonly #bus: Bus
  readonly #settings: SettingsService
  readonly #permissions: Permissions

  constructor(db: Db, bus: Bus, settings: SettingsService, permissions: Permissions) {
    this.#db = db
    this.#bus = bus
    this.#settings = settings
    this.#permissions = permissions
  }

  status() {
    const vault = this.#settings.get('obsidian.vault')
    const missing = !vault ? 'Kasa seçilmedi.' : ['AGENTS.md', 'Bilgi/Kayıt.md', 'Projeler'].filter(p => !fs.existsSync(path.join(vault, p))).join(', ')
    return { enabled: this.#settings.get('obsidian.enabled'), vault, ready: !missing, problem: missing ? (vault ? `Kasada bulunamadı: ${missing}` : missing) : null }
  }
  #vault() {
    const s = this.status()
    if (!s.enabled) throw new Error('Obsidian bağlantısı kapalı.')
    if (!s.ready) throw new Error(s.problem!)
    return s.vault!
  }

  pages(): NotePage[] {
    if (!this.status().ready) return []
    const root = path.join(this.status().vault!, 'Projeler')
    return fs.readdirSync(root, { recursive: true, withFileTypes: true }).flatMap((entry): NotePage[] => {
      if (!entry.isFile() || !entry.name.endsWith('.md')) return []
      const file = path.join(entry.parentPath, entry.name)
      const head = fs.readFileSync(file, 'utf8').slice(0, 2000).match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? ''
      if (!/^tip:\s*proje\s*$/m.test(head)) return []
      const value = (key: string) => head.match(new RegExp(`^${key}:\\s*(.*)$`, 'm'))?.[1]?.trim().replace(/^"|"$/g, '') ?? ''
      return [{ name: entry.name.slice(0, -3), file, status: value('durum'), next: value('sonraki') }]
    }).sort((a, b) => a.name.localeCompare(b.name, 'tr'))
  }

  suggest(project: Project) {
    const squash = (s: string) => fold(s).replace(/[^\p{L}\p{N}]/gu, '')
    return this.pages().find(p => squash(p.name) === squash(project.name))?.name ?? null
  }

  #page(project: Project) {
    const name = project.settings.obsidianPage
    const page = name ? this.pages().find(p => p.name === name) : null
    if (!page) throw new Error('Projeye bir takip sayfası bağlanmamış.')
    return page
  }

  read(project: Project) {
    const page = this.#page(project)
    return { ...page, content: fs.readFileSync(page.file, 'utf8') }
  }

  /** Göreve giden not özeti: proje sayfası ve kasadaki en ilgili iki bilgi. */
  async context(project: Project, text: string) {
    if (!this.status().enabled || !this.status().ready || !project.settings.obsidianPage) return null
    const { content, name } = this.read(project)
    const body = content.replace(/^---[\s\S]*?\n---\r?\n/, '').replace(/```[\s\S]*?```/g, '')
    const parts = [`### ${name}\n${clip(body.trim(), 3500)}`]
    if (this.#settings.get('obsidian.qmd')) for (const hit of await this.#search(text)) parts.push(`### ${hit.title}\n${clip(hit.text, 700)}`)
    return parts.join('\n\n')
  }

  /** qmd kabuksuz çalıştırılır; kullanıcı metni komut satırında yorumlanmaz. */
  #search(text: string) {
    const entry = path.join(process.env.APPDATA ?? '', 'npm/node_modules/@tobilu/qmd/bin/qmd')
    const query = keywords(text).filter(w => w.length > 3).slice(0, 6).join(' ')
    if (!query || !fs.existsSync(entry)) return Promise.resolve([])
    return new Promise<{ title: string; text: string }[]>(resolve => {
      execFile('node', [entry, 'search', query, '-c', 'Bilgi', '-n', '2', '--json'], { windowsHide: true, timeout: 6000, maxBuffer: 2_000_000 }, (error, stdout) => {
        try {
          if (error) throw error
          resolve((JSON.parse(stdout) as any[]).filter(h => h.score >= 0.5).map(h => ({ title: String(h.title), text: String(h.snippet).replace(/^@@.*?@@[^\n]*\n/, '') })))
        } catch { resolve([]) }
      })
    })
  }

  #map = (r: any): NoteRecord => ({ id: r.id, projectId: r.project_id, kind: r.kind, page: r.page, content: r.content, status: r.status, error: r.error, createdAt: r.created_at, writtenAt: r.written_at })
  list(projectId: string) { return this.#db.all<any>('SELECT * FROM obsidian_sync WHERE project_id=? ORDER BY created_at DESC, rowid DESC LIMIT 100', projectId).map(this.#map) }
  #get(id: string) {
    const row = this.#db.get<any>('SELECT * FROM obsidian_sync WHERE id=?', id)
    if (!row) throw new Error('Not kaydı bulunamadı.')
    return this.#map(row)
  }

  /** Görev sonucu, otomatik yazma açıkken de kullanıcı onayını bekler; yalnız tam izinli projede sorulmaz. */
  queueTaskResult(project: Project, text: string) {
    const summary = clip(plainNote(text, Infinity), statusLimit)
    return this.queue(project, 'status', summary, project.settings.autonomy !== 'full')
  }

  /** Aynı metin aynı projede ikinci kez kaydedilmez. */
  queue(project: Project, kind: NoteKind, text: string, requireApproval = false) {
    const verdict = this.#permissions.verdict(project, 'obsidian.write')
    if (verdict === 'deny') throw new Error('Proje izinleri Obsidian yazımını engelliyor.')
    this.#vault()
    const page = this.#page(project)
    const content = plainNote(text, kind === 'next' || kind === 'status' ? statusLimit : 600)
    const hash = createHash('sha256').update(kind + fold(content)).digest('hex')
    const same = this.#db.get<{ id: string; status: string; page: string }>('SELECT id,status,page FROM obsidian_sync WHERE project_id=? AND content_hash=?', project.id, hash)
    if (same?.status === 'written') throw new Error('Bu not daha önce yazılmış.')
    // Sayfa değiştiyse eski onay yeni sayfaya yazamasın.
    const id = same?.page === page.name ? same.id : newId()
    if (same) this.#db.update('obsidian_sync', same.id, {
      ...(id !== same.id ? { id, page: page.name, content, created_at: Date.now() } : {}),
      status: 'pending', error: null
    })
    else this.#db.insert('obsidian_sync', { id, project_id: project.id, kind, page: page.name, content, content_hash: hash, status: 'pending', created_at: Date.now() })
    if (!requireApproval && verdict === 'allow') return this.write(project, id)
    this.#bus.emit({ type: 'memories', projectId: project.id })
    return this.#get(id)
  }

  write(project: Project, id: string) {
    const record = this.#get(id)
    if (record.projectId !== project.id || record.page !== project.settings.obsidianPage) throw new Error('Not bu takip sayfasına ait değil.')
    if (this.#permissions.verdict(project, 'obsidian.write') === 'deny') throw new Error('Proje izinleri Obsidian yazımını engelliyor.')
    if (record.status === 'written') return record
    try {
      const vault = this.#vault()
      const page = this.#page(project)
      const next = updatePage(fs.readFileSync(page.file, 'utf8'), record)
      const logged = record.kind === 'decision' || record.kind === 'measurement'
      const log = path.join(vault, 'Bilgi', 'Kayıt.md')
      this.#save(page.file, next)
      if (logged) {
        const old = fs.readFileSync(log, 'utf8')
        const eol = eolOf(old)
        const title = clip(`${page.name} ${record.content.split(/[.:;]/)[0]}`, 80)
        fs.appendFileSync(log, `${old.endsWith('\n') ? '' : eol}${eol}## [${today()}] ${record.kind === 'decision' ? 'karar' : 'ölçüm'} | ${title}${eol}${record.content}${eol}`)
      }
      this.#db.update('obsidian_sync', id, { status: 'written', error: null, written_at: Date.now() })
    } catch (error) { this.#db.update('obsidian_sync', id, { status: 'failed', error: (error as Error).message }) }
    this.#bus.emit({ type: 'memories', projectId: project.id })
    return this.#get(id)
  }
  #save(file: string, text: string) {
    const temp = path.join(path.dirname(file), `.trio-${newId()}.tmp`)
    fs.writeFileSync(temp, text)
    try { fs.renameSync(temp, file) } finally { fs.rmSync(temp, { force: true }) }
  }

  reject(id: string) {
    const record = this.#get(id)
    if (record.status === 'written') throw new Error('Yazılmış not reddedilemez.')
    this.#db.update('obsidian_sync', id, { status: 'rejected' })
    this.#bus.emit({ type: 'memories', projectId: record.projectId })
  }
}
