import type { Attachment, Conversation, Message } from '../../shared/types/domain.ts'
import { clip, fold, keywords, oneLine, stem, words } from '../../shared/text.ts'
import { newId, parse, type Db } from '../database/db.ts'
import type { Bus } from './bus.ts'

interface Row {
  id: string; project_id: string; title: string; auto_title: number; pinned: number
  archived_at: number | null; draft: string; created_at: number; updated_at: number
}
interface MessageRow {
  seq: number; id: string; conversation_id: string; role: Message['role']; content: string; status: Message['status']
  provider: Message['provider']; agent_id: string | null; agent_name: string | null; task_id: string | null
  created_at: number; edited_at: number | null; attachments: string; files: string
}

/** Arama kutusu bütün sözcükleri ister; konu eşleştirme köklerden herhangi birini yeterli sayar. */
export const matchAll = (text: string) => words(text).slice(0, 24).map(w => `"${w}"*`).join(' ')
export const matchAny = (text: string) => [...new Set(keywords(text).map(stem))].slice(0, 32).map(w => `"${w}"*`).join(' OR ')

/** İlk mesajdan başlık çıkarır; model çağrısı harcamaz. */
export function titleFrom(text: string) {
  const clean = oneLine(text.replace(/```[\s\S]*?```/g, ' ').replace(/^\/\w+\s*/, '').replace(/(^|\s)@[\p{L}\d_-]+/gu, ' '))
  if (!clean) return 'Yeni sohbet'
  const sentence = clean.split(/(?<=[.!?])\s/)[0]!
  return clip(sentence.replace(/[.!]$/, ''), 52)
}

export class Conversations {
  readonly #db: Db
  readonly #bus: Bus
  constructor(db: Db, bus: Bus) { this.#db = db; this.#bus = bus }

  #map = (r: Row): Conversation => ({
    id: r.id, projectId: r.project_id, title: r.title, autoTitle: !!r.auto_title, pinned: !!r.pinned,
    archivedAt: r.archived_at, createdAt: r.created_at, updatedAt: r.updated_at, draft: r.draft
  })
  #message = (r: MessageRow): Message => ({
    id: r.id, seq: r.seq, conversationId: r.conversation_id, role: r.role, content: r.content, status: r.status, provider: r.provider,
    agentId: r.agent_id, agentName: r.agent_name, taskId: r.task_id, createdAt: r.created_at, editedAt: r.edited_at,
    attachments: parse<Attachment[]>(r.attachments, []), files: parse<string[]>(r.files, [])
  })
  #changed(id: string) { this.#bus.emit({ type: 'conversations', projectId: this.get(id).projectId }) }

  list(projectId: string) {
    return this.#db.all<Row>('SELECT * FROM conversations WHERE project_id=? ORDER BY pinned DESC, updated_at DESC', projectId).map(this.#map)
  }
  get(id: string) {
    const row = this.#db.get<Row>('SELECT * FROM conversations WHERE id=?', id)
    if (!row) throw new Error('Sohbet bulunamadı.')
    return this.#map(row)
  }

  create(projectId: string, title = 'Yeni sohbet', forkedFrom: string | null = null) {
    const id = newId()
    const now = Date.now()
    this.#db.insert('conversations', { id, project_id: projectId, title, forked_from: forkedFrom, created_at: now, updated_at: now })
    this.#changed(id)
    return this.get(id)
  }

  update(id: string, patch: { title?: string; pinned?: boolean; archived?: boolean; draft?: string }) {
    const row: Record<string, string | number | null> = {}
    if (patch.title !== undefined) {
      const title = oneLine(patch.title)
      if (!title) throw new Error('Başlık boş olamaz.')
      Object.assign(row, { title: clip(title, 120), auto_title: 0 })
    }
    if (patch.pinned !== undefined) row.pinned = Number(patch.pinned)
    if (patch.archived !== undefined) row.archived_at = patch.archived ? Date.now() : null
    if (patch.draft !== undefined) row.draft = patch.draft
    this.#db.update('conversations', id, row)
    if (Object.keys(row).some(k => k !== 'draft')) this.#changed(id)
    return this.get(id)
  }

  remove(id: string) {
    const { projectId } = this.get(id)
    this.#db.tx(() => {
      this.#db.run('DELETE FROM messages_fts WHERE rowid IN (SELECT seq FROM messages WHERE conversation_id=?)', id)
      this.#db.run('DELETE FROM conversations WHERE id=?', id)
    })
    this.#bus.emit({ type: 'conversations', projectId })
  }

  messages(id: string, before = Number.MAX_SAFE_INTEGER, limit = 60) {
    const rows = this.#db.all<MessageRow>('SELECT * FROM messages WHERE conversation_id=? AND seq<? ORDER BY seq DESC LIMIT ?', id, before, limit + 1)
    return { messages: rows.slice(0, limit).reverse().map(this.#message), more: rows.length > limit }
  }
  message(id: string) {
    const row = this.#db.get<MessageRow>('SELECT * FROM messages WHERE id=?', id)
    if (!row) throw new Error('Mesaj bulunamadı.')
    return this.#message(row)
  }

  #index(seq: number, content: string) {
    this.#db.run('DELETE FROM messages_fts WHERE rowid=?', seq)
    if (content) this.#db.run('INSERT INTO messages_fts(rowid,body) VALUES(?,?)', seq, fold(content))
  }

  add(conversationId: string, input: Partial<Omit<Message, 'conversationId'>> & { role: Message['role']; content: string }) {
    const id = input.id ?? newId()
    const now = Date.now()
    this.#db.tx(() => {
      const seq = this.#db.insert('messages', {
        ...(input.seq ? { seq: input.seq } : {}), id, conversation_id: conversationId, role: input.role, content: input.content, status: input.status ?? 'done',
        provider: input.provider ?? null, agent_id: input.agentId ?? null, agent_name: input.agentName ?? null, task_id: input.taskId ?? null,
        created_at: input.createdAt ?? now, edited_at: input.editedAt ?? null,
        attachments: JSON.stringify(input.attachments ?? []), files: JSON.stringify(input.files ?? [])
      })
      this.#index(seq, input.content)
      const conversation = this.get(conversationId)
      this.#db.update('conversations', conversationId, {
        updated_at: now, ...(input.role === 'user' && conversation.autoTitle && conversation.title === 'Yeni sohbet' ? { title: titleFrom(input.content) } : {})
      })
    })
    this.#changed(conversationId)
    const message = this.message(id)
    this.#bus.emit({ type: 'message', message })
    return message
  }

  edit(id: string, patch: Partial<Pick<Message, 'content' | 'status' | 'provider' | 'agentId' | 'agentName' | 'taskId'>>, byUser = false) {
    const message = this.message(id)
    this.#db.tx(() => {
      this.#db.update('messages', id, {
        ...(patch.content !== undefined ? { content: patch.content } : {}), ...(patch.status ? { status: patch.status } : {}),
        ...(patch.provider !== undefined ? { provider: patch.provider } : {}), ...(patch.agentId !== undefined ? { agent_id: patch.agentId } : {}),
        ...(patch.agentName !== undefined ? { agent_name: patch.agentName } : {}), ...(patch.taskId !== undefined ? { task_id: patch.taskId } : {}),
        ...(byUser ? { edited_at: Date.now() } : {})
      })
      if (patch.content !== undefined) this.#index(message.seq, patch.content)
    })
    const next = this.message(id)
    this.#bus.emit({ type: 'message', message: next })
    return next
  }

  removeMessage(id: string) {
    const message = this.message(id)
    this.#db.tx(() => {
      this.#db.run('DELETE FROM messages_fts WHERE rowid=?', message.seq)
      this.#db.run('DELETE FROM messages WHERE id=?', id)
    })
    this.#bus.emit({ type: 'message.removed', conversationId: message.conversationId, id })
  }

  /** Mesaja kadar olan kısmı yeni sohbete kopyalar; asıl sohbet değişmez. */
  fork(messageId: string, options: { title?: string; archived?: boolean; whole?: boolean } = {}) {
    const message = this.message(messageId)
    const source = this.get(message.conversationId)
    const rows = this.#db.all<MessageRow>('SELECT * FROM messages WHERE conversation_id=? AND seq<=? ORDER BY seq',
      source.id, options.whole ? Number.MAX_SAFE_INTEGER : message.seq)
    const target = this.#db.tx(() => {
      const created = this.create(source.projectId, clip(options.title ?? `${source.title} (kopya)`, 120), source.id)
      for (const row of rows) {
        const { id: _, seq: __, conversationId: ___, ...rest } = this.#message(row)
        const copy = { ...rest, id: newId(), status: rest.status === 'streaming' ? 'cancelled' as const : rest.status }
        const seq = this.#db.insert('messages', {
          id: copy.id, conversation_id: created.id, role: copy.role, content: copy.content, status: copy.status, provider: copy.provider,
          agent_id: copy.agentId, agent_name: copy.agentName, task_id: copy.taskId, created_at: copy.createdAt, edited_at: copy.editedAt,
          attachments: JSON.stringify(copy.attachments), files: JSON.stringify(copy.files)
        })
        this.#index(seq, copy.content)
      }
      if (options.archived) this.#db.update('conversations', created.id, { archived_at: Date.now(), auto_title: 0 })
      return created
    })
    this.#changed(target.id)
    return this.get(target.id)
  }

  /** Düzenlenen mesajdan sonrasını kaldırır; önceki hali arşive kopyalanır. */
  rewind(messageId: string, content: string) {
    const message = this.message(messageId)
    const later = this.#db.all<{ id: string }>('SELECT id FROM messages WHERE conversation_id=? AND seq>? ORDER BY seq', message.conversationId, message.seq)
    if (later.length) this.fork(messageId, { whole: true, archived: true, title: `${this.get(message.conversationId).title} (düzenleme öncesi)` })
    for (const { id } of later) this.removeMessage(id)
    return this.edit(messageId, { content }, true)
  }

  search(projectId: string, query: string, limit = 30) {
    const match = matchAll(query)
    if (!match) return []
    const first = words(query)[0]!
    return this.#db.all<{ id: string; conversation_id: string; title: string; content: string; created_at: number; archived_at: number | null }>(
      `SELECT m.id, m.conversation_id, c.title, m.content, m.created_at, c.archived_at FROM messages_fts f
       JOIN messages m ON m.seq=f.rowid JOIN conversations c ON c.id=m.conversation_id
       WHERE messages_fts MATCH ? AND c.project_id=? ORDER BY bm25(messages_fts) LIMIT ?`, match, projectId, limit
    ).map(r => {
      const at = Math.max(0, fold(r.content).indexOf(first) - 40)
      return { messageId: r.id, conversationId: r.conversation_id, title: r.title, archived: !!r.archived_at, at: r.created_at, snippet: (at ? '…' : '') + clip(oneLine(r.content.slice(at)), 140) }
    })
  }

  /** Aynı sohbetin eski, konuyla ilgili mesajları. Başka projeden asla getirmez. */
  related(conversationId: string, text: string, beforeSeq: number, limit: number) {
    const match = matchAny(text)
    if (!match) return []
    return this.#db.all<MessageRow>(
      `SELECT m.* FROM messages_fts f JOIN messages m ON m.seq=f.rowid
       WHERE messages_fts MATCH ? AND m.conversation_id=? AND m.seq<? AND m.status='done' ORDER BY bm25(messages_fts) LIMIT ?`,
      match, conversationId, beforeSeq, limit).map(this.#message).sort((a, b) => a.seq - b.seq)
  }

  exportMarkdown(id: string) {
    const conversation = this.get(id)
    const date = (at: number) => new Date(at).toLocaleString('tr-TR')
    const body = this.messages(id, undefined, 100_000).messages.map(m =>
      `## ${m.role === 'user' ? 'Kullanıcı' : m.agentName ?? 'Asistan'} · ${date(m.createdAt)}\n\n${m.content}`)
    return `# ${conversation.title}\n\n${body.join('\n\n')}\n`
  }

  /** Açılışta yarım kalmış yanıtları kapatır. */
  settleStreaming() { this.#db.run("UPDATE messages SET status='cancelled' WHERE status='streaming'") }
}
