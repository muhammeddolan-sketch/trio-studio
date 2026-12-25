import { useMemo, useState } from 'react'
import type { Memory, MemoryCategory, Task } from '../../../shared/types/domain.ts'
import { Brand, Icon, isIcon, ProviderMark } from '../../components/icons.tsx'
import { openMenu, type MenuItem } from '../../components/popover.tsx'
import { attempt, Button, confirm, Empty, IconButton, SearchInput, Select, Tabs, Textarea } from '../../components/ui.tsx'
import { useDebounced, useNow, useQuery } from '../../hooks/use.ts'
import { call } from '../../lib/api.ts'
import { activeStatuses, ago, duration, memoryNames, statusNames } from '../../lib/format.ts'
import { app, currentDraft, editDraft, openConversation, show } from '../../stores/app.ts'
import { showChat } from '../../stores/files.ts'
import { ApprovalCard } from '../chat/TaskCard.tsx'
import { VaultNotes } from './VaultNotes.tsx'

export function RightPanel() {
  const tab = app.use(s => s.rightTab)
  const tasks = app.use(s => s.tasks)
  const projectId = app.use(s => s.projectId)
  const waiting = tasks.filter(t => activeStatuses.includes(t.status)).length
  return <>
    <Tabs label="Sağ panel" value={tab} onChange={rightTab => app.set({ rightTab })} tabs={[{ id: 'team', label: 'Ekip' }, { id: 'tasks', label: 'Görevler', badge: waiting }, { id: 'memory', label: 'Hafıza' }]} />
    {tab === 'team' ? <TeamPanel /> : tab === 'tasks' ? <TaskPanel /> : <MemoryPanel key={projectId} />}
  </>
}

function TeamPanel() {
  const agents = app.use(s => s.agents)
  const teams = app.use(s => s.teams)
  const projectId = app.use(s => s.projectId)!
  const draft = app.use(currentDraft)
  const usable = agents.filter(a => a.enabled && (!a.projectIds || a.projectIds.includes(projectId)))
  const choose = (patch: { agentId?: string; teamId?: string }) => { editDraft({ agentId: null, teamId: null, provider: null, model: null, skip: [], ...patch }); app.set({ overlay: false }); showChat() }
  return <div className="scroll panel-body">
    <div className="section-title"><span>Ekipler</span><IconButton icon="edit" size={13} label="Ekipleri düzenle" onClick={() => show({ kind: 'settings', page: 'teams' })} /></div>
    <button type="button" className="row person" aria-pressed={!draft.teamId && !draft.agentId && !draft.provider} onClick={() => choose({})}><Brand size={13} /><span>Otomatik<small>İsteğe göre en az uzman</small></span></button>
    {teams.map(t => <button key={t.id} type="button" className="row person" aria-pressed={draft.teamId === t.id} onClick={() => choose({ teamId: t.id })}><Icon name="users" /><span>{t.name}<small>{t.description}</small></span></button>)}
    {!teams.length && <button type="button" className="row person" onClick={() => show({ kind: 'settings', page: 'teams' })}><Icon name="plus" /><span>Ekip kur<small>Kendin seç veya Trio önersin</small></span></button>}
    <div className="section-title"><span>Uzmanlar</span><IconButton icon="edit" size={13} label="Uzmanları düzenle" onClick={() => show({ kind: 'settings', page: 'agents' })} /></div>
    {usable.map(a => <button key={a.id} type="button" className="row person" aria-pressed={draft.agentId === a.id} onClick={() => choose({ agentId: a.id })}><span className={`tint ${a.color}`}><Icon name={isIcon(a.icon) ? a.icon : 'tool'} /></span><span>{a.name}<small>{a.description}</small></span><ProviderMark id={a.provider} /></button>)}
  </div>
}

function TaskPanel() {
  const tasks = app.use(s => s.tasks)
  const approvals = app.use(s => s.approvals)
  const queued = useMemo(() => tasks.filter(t => t.status === 'queued').sort((a, b) => b.priority - a.priority || a.position - b.position), [tasks])
  const active = tasks.filter(t => activeStatuses.includes(t.status) && t.status !== 'queued')
  const done = tasks.filter(t => !activeStatuses.includes(t.status))
  const [over, setOver] = useState<string | null>(null)
  const loose = approvals.filter(a => !a.taskId)
  const [notices, setNotices] = useState(false)
  const pending = tasks.filter(t => t.status === 'approval' || approvals.some(a => a.taskId === t.id))
  const recent = done.filter(t => t.status !== 'cancelled' && !pending.includes(t)).sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))
  if (!tasks.length && !loose.length) return <Empty icon="clipboard" title="Görev yok"><p>Gönderdiğin her istek burada izlenir.</p></Empty>
  return <div className="scroll panel-body">
    <Button small icon="bell" onClick={() => setNotices(!notices)}>{notices ? 'Tüm görevlere dön' : `Bildirimler · ${pending.length + loose.length} onay bekliyor`}</Button>
    {loose.map(a => <ApprovalCard key={a.id} approval={a} />)}
    {notices ? <>
      {pending.map(t => <TaskRow key={t.id} task={t} />)}
      <div className="section-title"><span>Son sonuçlar</span></div>
      {recent.slice(0, 30).map(t => <TaskRow key={t.id} task={t} />)}
    </> : <>
    {active.length > 0 && <div className="section-title"><span>Aktif</span></div>}
    {active.map(t => <TaskRow key={t.id} task={t} />)}
    {queued.length > 0 && <div className="section-title"><span>Sırada</span></div>}
    {queued.map(t => <div key={t.id} draggable={queued.length > 1} data-over={over === t.id || undefined} onDragStart={e => { e.dataTransfer.setData('trio/task', t.id); e.dataTransfer.effectAllowed = 'move' }}
      onDragOver={e => { if (e.dataTransfer.types.includes('trio/task')) { e.preventDefault(); setOver(t.id) } }} onDragLeave={() => setOver(null)}
      onDrop={e => { const id = e.dataTransfer.getData('trio/task'); setOver(null); if (id && id !== t.id) void attempt(() => call('tasks.update', { id, before: t.id })) }}><TaskRow task={t} first={queued[0]} /></div>)}
    {done.length > 0 && <div className="section-title"><span>Geçmiş</span></div>}
    {done.map(t => <TaskRow key={t.id} task={t} />)}
    </>}
  </div>
}

function TaskRow({ task: t, first }: { task: Task; first?: Task }) {
  const running = ['preparing', 'running'].includes(t.status)
  const now = useNow(running)
  const act = (channel: 'tasks.cancel' | 'tasks.pause' | 'tasks.resume' | 'tasks.retry') => () => void attempt(() => call(channel, { id: t.id }))
  const items: MenuItem[] = [
    ...(t.status === 'queued' ? ([-1, 0, 1] as const).map((priority, i) => ({
      label: `${['Düşük', 'Normal', 'Yüksek'][i]} öncelik${priority === t.priority ? ' ✓' : ''}`,
      run: () => void attempt(() => call('tasks.update', { id: t.id, priority }))
    })) : []),
    ...(t.status === 'queued' && first && first.id !== t.id ? [{ label: 'En öne al', icon: 'send' as const, run: () => void attempt(() => call('tasks.update', { id: t.id, before: first.id })) }] : []),
    ...(['queued', ...(t.steps.length > 1 ? ['running'] : [])].includes(t.status) ? [{ label: t.status === 'running' ? 'Bu adımdan sonra duraklat' : 'Duraklat', icon: 'pause' as const, run: act('tasks.pause') }] : []),
    ...(['paused', 'quota', 'recovery'].includes(t.status) ? [{ label: 'Sürdür', icon: 'play' as const, run: act('tasks.resume') }] : []),
    ...(['failed', 'cancelled'].includes(t.status) ? [{ label: 'Yeniden dene', icon: 'refresh' as const, run: act('tasks.retry') }] : []),
    ...(activeStatuses.includes(t.status) ? [{ label: 'İptal et', icon: 'close' as const, danger: true, run: act('tasks.cancel') }] : [])
  ]
  const elapsed = t.startedAt ? duration((t.finishedAt ?? now) - t.startedAt) : ''
  return <div className="row task-row" data-status={t.status}>
    <button type="button" className="row-main" title={t.prompt} onClick={() => { app.set({ overlay: false }); void openConversation(t.conversationId) }}>
      {running ? <span className="spinner" /> : <span className={`dot ${t.status}`} />}<span className="grow">{t.title}<small>{[statusNames[t.status], elapsed, t.finishedAt ? ago(t.finishedAt) : ''].filter(Boolean).join(' · ')}</small></span></button>
    {items.length > 0 && <IconButton icon="more" size={14} label={`${t.title}: işlemler`} onClick={e => openMenu(e.currentTarget, items)} />}
  </div>
}

function MemoryPanel() {
  const projectId = app.use(s => s.projectId)!
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const text = useDebounced(query, 200)
  const [items] = useQuery(() => call('memory.list', { projectId, query: text }), [projectId, text], e => e.type === 'memories' && e.projectId === projectId)
  const suggested = items?.filter(m => m.status === 'suggested') ?? []
  const rest = items?.filter(m => m.status !== 'suggested') ?? []
  return <>
    <div className="toolbar"><SearchInput value={query} onChange={setQuery} placeholder="Hafızada ara" /><IconButton icon="plus" label="Kayıt ekle" onClick={() => setAdding(true)} /></div>
    <div className="scroll panel-body">
      {!query && <VaultNotes />}
      {adding && <MemoryForm onClose={() => setAdding(false)} onSave={(category, content) => attempt(async () => { await call('memory.add', { projectId, category, content }); setAdding(false) })} />}
      {suggested.length > 0 && <><div className="section-title"><span>Öneriler</span></div>{suggested.map(m => <MemoryRow key={m.id} memory={m} />)}</>}
      {suggested.length > 0 && rest.length > 0 && <div className="section-title"><span>Kayıtlar</span></div>}
      {rest.map(m => <MemoryRow key={m.id} memory={m} />)}
      {items && !items.length && !adding && <Empty icon="memory" title={query ? 'Eşleşen kayıt yok' : 'Hafıza boş'}>{!query && <p>Kararları ve tercihleri buraya yaz. Üç araç da görevle ilgili olanları görür.</p>}</Empty>}
    </div>
  </>
}

const categoryOptions = (Object.keys(memoryNames) as MemoryCategory[]).map(value => ({ value, label: memoryNames[value] }))
function MemoryForm({ memory, onSave, onClose }: { memory?: Memory; onSave: (category: MemoryCategory, content: string) => Promise<unknown>; onClose: () => void }) {
  const [category, setCategory] = useState<MemoryCategory>(memory?.category ?? 'decision')
  const [content, setContent] = useState(memory?.content ?? '')
  return <form className="memory-form" onSubmit={e => { e.preventDefault(); void onSave(category, content.trim()) }}>
    <Select label="Tür" value={category} options={categoryOptions} onChange={setCategory} />
    <Textarea autoFocus rows={4} maxLength={4000} value={content} aria-label="İçerik" placeholder="Örneğin: Ödeme sayfasında yeni bağımlılık kullanılmaz." onChange={e => setContent(e.target.value)} />
    <div className="inline end"><Button small look="ghost" onClick={onClose}>Vazgeç</Button><Button small look="primary" type="submit" disabled={!content.trim()}>Kaydet</Button></div>
  </form>
}

const sources = { user: 'Senin notun', model: 'Asistan önerisi', auto: 'Görevden', obsidian: 'Obsidian' }
function MemoryRow({ memory: m }: { memory: Memory }) {
  const [editing, setEditing] = useState(false)
  const update = (patch: Partial<Pick<Memory, 'pinned' | 'status' | 'importance' | 'category' | 'content'>>) => attempt(async () => { await call('memory.update', { id: m.id, ...patch }) })
  if (editing) return <MemoryForm memory={m} onClose={() => setEditing(false)} onSave={async (category, content) => { await update({ category, content }); setEditing(false) }} />
  const remove = async () => { if (await confirm({ title: 'Kayıt silinsin mi?', text: m.content.slice(0, 200), action: 'Sil', danger: true })) await attempt(() => call('memory.remove', { id: m.id })) }
  return <article className="memory" data-status={m.status}>
    <header>{m.pinned && <Icon name="pin" size={12} />}<b className="grow">{memoryNames[m.category]}</b>{m.status === 'disabled' && <small>kapalı</small>}{m.status === 'outdated' && <small>eskimiş</small>}
      {m.status !== 'suggested' && <IconButton icon="more" size={14} label="Kayıt işlemleri" onClick={e => openMenu(e.currentTarget, [
        { label: 'Düzenle', icon: 'edit', run: () => setEditing(true) }, { label: m.pinned ? 'Sabitlemeyi kaldır' : 'Her görevde kullan', icon: 'pin', run: () => void update({ pinned: !m.pinned }) },
        { label: m.status === 'active' ? 'Devre dışı bırak' : 'Etkinleştir', icon: m.status === 'active' ? 'pause' : 'play', run: () => void update({ status: m.status === 'active' ? 'disabled' : 'active' }) },
        ...(m.status === 'active' ? [{ label: 'Eskimiş say', icon: 'clock' as const, run: () => void update({ status: 'outdated' }) }] : []),
        { heading: 'Önem' }, ...([3, 2, 1] as const).map(v => ({ label: { 1: 'Düşük', 2: 'Normal', 3: 'Yüksek' }[v], checked: m.importance === v, run: () => void update({ importance: v }) })),
        'sep', { label: 'Sil', icon: 'trash', danger: true, run: () => void remove() }])} />}</header>
    <p>{m.content}</p>
    {m.status === 'suggested' ? <div className="inline end"><Button small look="ghost" onClick={() => attempt(() => call('memory.remove', { id: m.id }))}>Yok say</Button><Button small onClick={() => setEditing(true)}>Düzenle</Button><Button small look="primary" onClick={() => update({ status: 'active' })}>Kaydet</Button></div>
      : <small title={m.files.join('\n') || undefined}>{sources[m.source]} · {ago(m.updatedAt)}{m.files.length > 0 && ` · ${m.files.length} dosya`}</small>}
  </article>
}
