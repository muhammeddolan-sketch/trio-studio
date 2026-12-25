import { useState } from 'react'
import { attempt, Button, Dialog, IconButton, Loading, Select, Textarea } from '../../components/ui.tsx'
import { useQuery } from '../../hooks/use.ts'
import { call, type Output } from '../../lib/api.ts'
import { ago } from '../../lib/format.ts'
import { app, currentProject, show } from '../../stores/app.ts'
import { Markdown } from '../chat/MessageView.tsx'

type Note = Output<'obsidian.notes'>[number]
const kinds: Record<Note['kind'], string> = { decision: 'Karar', measurement: 'Ölçüm', status: 'Şu anki durum', next: 'Sıradaki adım' }
const options = (Object.keys(kinds) as Note['kind'][]).map(value => ({ value, label: kinds[value] }))

/** Obsidian'daki takip sayfasına giden notlar. Bağlantı kapalıyken hiç görünmez. */
export function VaultNotes() {
  const project = app.use(currentProject)!
  const enabled = app.use(s => s.settings['obsidian.enabled'])
  const page = project.settings.obsidianPage
  const [notes] = useQuery(async () => (enabled ? await call('obsidian.notes', { projectId: project.id }) : []), [enabled, project.id], e => e.type === 'memories' && e.projectId === project.id)
  const [writing, setWriting] = useState(false)
  if (!enabled) return null
  const waiting = notes?.filter(n => n.status === 'pending' || n.status === 'failed') ?? []
  const last = notes?.find(n => n.status === 'written')
  return <section className="vault" aria-label="Obsidian">
    <div className="section-title"><span className="grow" title={page ?? undefined}>{page ? `Obsidian: ${page}` : 'Obsidian'}</span>
      {page && <><IconButton icon="eye" size={14} label="Sayfayı göster" onClick={() => show({ kind: 'vault' })} /><IconButton icon="plus" size={14} label="Kasaya not yaz" onClick={() => setWriting(true)} /></>}</div>
    {!page && <p className="faint pad">Bu projeye bir takip sayfası bağlı değil. <button type="button" className="link" onClick={() => show({ kind: 'settings', page: 'obsidian' })}>Bağla</button></p>}
    {writing && <NoteForm projectId={project.id} onClose={() => setWriting(false)} />}
    {waiting.map(n => <article key={n.id} className="memory" data-status="suggested">
      <header><b className="grow">{kinds[n.kind]}</b></header><p>{n.content}</p>
      {n.error && <small className="error-text">{n.error}</small>}
      <div className="inline end"><Button small look="ghost" onClick={() => attempt(() => call('obsidian.reject', { id: n.id }))}>Yok say</Button><Button small look="primary" onClick={() => write(project.id, n.id)}>{n.error ? 'Yeniden dene' : 'Kasaya yaz'}</Button></div></article>)}
    {page && !waiting.length && !writing && last && <p className="faint pad" title={last.content}>Son not: {kinds[last.kind].toLocaleLowerCase('tr')}, {ago(last.writtenAt!)}</p>}
  </section>
}
/** Yazılamayan not listede sebebiyle kalır. */
const write = (projectId: string, id: string) => attempt(async () => { const note = await call('obsidian.write', { projectId, id }); if (note.error) throw new Error(note.error) })

function NoteForm({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const [kind, setKind] = useState<Note['kind']>('decision')
  const [text, setText] = useState('')
  const max = kind === 'status' || kind === 'next' ? 240 : 600
  // Notu yazan kullanıcıdır; ayrıca onay beklemez.
  const save = () => attempt(async () => {
    const note = await call('obsidian.queue', { projectId, kind, text })
    if (note.status !== 'written') await write(projectId, note.id)
    onClose()
  })
  return <form className="memory-form" onSubmit={e => { e.preventDefault(); void save() }}>
    <Select label="Not türü" value={kind} options={options} onChange={setKind} />
    <Textarea autoFocus rows={4} value={text} aria-label="Not" placeholder={kind === 'measurement' ? 'Örneğin: Açılış süresi 1,2 saniyeden 0,7 saniyeye indi.' : 'Tek paragraf, düz cümle.'} onChange={e => setText(e.target.value)} />
    <div className="inline end"><small className={`grow${text.length > max ? ' error-text' : ''}`}>{text.length}/{max}</small><Button small look="ghost" onClick={onClose}>Vazgeç</Button><Button small look="primary" type="submit" disabled={!text.trim() || text.length > max}>Kasaya yaz</Button></div>
  </form>
}

export function VaultDialog() {
  const projectId = app.use(s => s.projectId)!
  const [page] = useQuery(async () => await call('obsidian.page', { projectId }).catch((e: Error) => e.message), [projectId])
  // Kasa bağları burada açılamaz; görünen adlarıyla düz metin olur. Kutu türü ([!summary]) Obsidian'a özgüdür.
  const plain = (text: string) => text.replace(/^---[\s\S]*?\n---\r?\n/, '').replace(/^(>\s*)\[!\w+\][+-]?\s*/gm, '$1').replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, alias?: string) => alias ?? target)
  return <Dialog title={!page || typeof page === 'string' ? 'Takip sayfası' : page.name} size="large" onClose={() => show(null)}>
    {!page ? <Loading /> : typeof page === 'string' ? <p className="error-text">{page}</p> : <div className="scroll grow vault-page"><Markdown text={plain(page.content)} /></div>}
  </Dialog>
}
