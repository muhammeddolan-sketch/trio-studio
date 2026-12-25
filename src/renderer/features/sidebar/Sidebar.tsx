import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import type { Conversation } from '../../../shared/types/domain.ts'
import { Icon } from '../../components/icons.tsx'
import { openMenu, type MenuItem } from '../../components/popover.tsx'
import { attempt, Button, IconButton, prompt, SearchInput } from '../../components/ui.tsx'
import { useDebounced, useQuery } from '../../hooks/use.ts'
import { call } from '../../lib/api.ts'
import { ago, busyStatuses } from '../../lib/format.ts'
import { app, archiveConversation, archiveProject, closeProject, createProject, currentProject, newChat, openConversation, openProject, pickProject, removeConversation, show } from '../../stores/app.ts'
import { openPreview } from '../../stores/files.ts'
import { git } from '../../stores/git.ts'
import { FileTree } from '../files/FileTree.tsx'

export function Sidebar() {
  const project = app.use(currentProject)!
  const [filesOpen, setFilesOpen] = useState(true)
  return <>
    <ProjectSwitcher />
    {project.missing && <div className="notice"><Icon name="alert" /><span>Klasör yerinde değil.</span><Button small onClick={() => show({ kind: 'project' })}>Bağla</Button></div>}
    <Button icon="plus" className="new-chat" disabled={!!project.archivedAt} onClick={() => newChat()}>Yeni sohbet</Button>
    <Conversations projectId={project.id} />
    <section className={`side-files${filesOpen ? '' : ' closed'}`}>
      <button type="button" className="section-head" aria-expanded={filesOpen} onClick={() => setFilesOpen(!filesOpen)}><Icon name="right" size={12} />Dosyalar</button>
      {filesOpen && !project.missing && <FileTree key={project.id} projectId={project.id} />}
    </section>
    {!project.missing && <Tools />}
  </>
}

function Tools() {
  const status = git.use(s => s.status)
  const changed = status?.files.length ?? 0
  return <footer className="side-tools">
    {status?.repo && <button type="button" aria-label={`Git: ${status.branch ?? 'dal dışında'}, ${changed} değişiklik`} onClick={() => show({ kind: 'git' })}><Icon name="branch" size={14} /><span>{status.branch ?? 'dal dışında'}</span>
      {status.ahead > 0 && <small>↑{status.ahead}</small>}{status.behind > 0 && <small>↓{status.behind}</small>}{changed > 0 && <i className="badge">{changed}</i>}</button>}
    <button type="button" onClick={() => openPreview()}><Icon name="eye" size={14} /><span>Önizleme</span></button>
    <button type="button" onClick={() => show({ kind: 'extensions', tab: 'skills' })}><Icon name="book" size={14} /><span>Eklentiler</span></button>
  </footer>
}

function ProjectSwitcher() {
  const project = app.use(currentProject)!
  const projects = app.use(s => s.projects)
  const open = (e: MouseEvent) => openMenu(e.currentTarget, [
    ...projects.filter(p => !p.archivedAt).sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.openedAt - a.openedAt).slice(0, 8).map((p): MenuItem => ({
      label: p.name, hint: p.missing ? 'Klasör yerinde değil' : p.path, checked: p.id === project.id, run: () => { if (p.id !== project.id) void openProject(p.id) }
    })),
    'sep', { label: 'Klasör aç', icon: 'folder', run: () => void pickProject() }, { label: 'Yeni proje', icon: 'folderPlus', run: () => void createProject() },
    { label: 'Tüm projeler', icon: 'archive', run: () => show({ kind: 'projects' }) }
  ], { label: 'Projeler' })
  return <div className="project-switch">
    <button type="button" className="select" aria-haspopup="menu" title={project.path} onClick={open}><Icon name="folder" /><span className="grow">{project.name}</span><Icon name="down" size={13} /></button>
    <IconButton icon="more" label="Proje işlemleri" onClick={e => openMenu(e.currentTarget, [
      { label: 'Proje ayarları', icon: 'settings', run: () => show({ kind: 'project' }) },
      { label: 'Klasörde göster', icon: 'open', disabled: project.missing, run: () => void attempt(() => call('files.reveal', { projectId: project.id, path: '' })) },
      { label: 'Projeyi kapat', icon: 'close', run: () => void closeProject() },
      'sep', { label: 'Arşivle', icon: 'archive', run: () => void archiveProject(project) }
    ])} />
  </div>
}

function Conversations({ projectId }: { projectId: string }) {
  const all = app.use(s => s.conversations)
  const current = app.use(s => s.conversationId)
  const tasks = app.use(s => s.tasks)
  const [query, setQuery] = useState('')
  const [archived, setArchived] = useState(false)
  const text = useDebounced(query.trim(), 200)
  const [hits] = useQuery(() => (text ? call('conversations.search', { projectId, query: text }) : Promise.resolve([])), [text, projectId])
  const items = useMemo(() => all.filter(c => !!c.archivedAt === archived), [all, archived])
  const count = all.filter(c => c.archivedAt).length
  useEffect(() => { if (archived && !count) setArchived(false) }, [archived, count])
  const lower = (s: string) => s.toLocaleLowerCase('tr')
  const titles = text ? all.filter(c => lower(c.title).includes(lower(text))) : items

  const row = (c: Conversation) => {
    const status = tasks.find(t => t.conversationId === c.id && [...busyStatuses, 'approval'].includes(t.status))?.status
    const menu = (anchor: Element | { x: number; y: number }) => openMenu(anchor, [
      { label: c.pinned ? 'Sabitlemeyi kaldır' : 'Sabitle', icon: 'pin', run: () => void attempt(() => call('conversations.update', { id: c.id, pinned: !c.pinned })) },
      { label: 'Yeniden adlandır', icon: 'edit', run: async () => { const title = await prompt({ title: 'Sohbeti adlandır', label: 'Başlık', value: c.title, action: 'Kaydet' }); if (title) await attempt(() => call('conversations.update', { id: c.id, title })) } },
      { label: 'Dışa aktar', icon: 'export', run: () => void attempt(async () => { await call('conversations.export', { id: c.id }) }) },
      { label: c.archivedAt ? 'Arşivden çıkar' : 'Arşivle', icon: c.archivedAt ? 'restore' : 'archive', run: () => void archiveConversation(c, !c.archivedAt) },
      'sep', { label: 'Sil', icon: 'trash', danger: true, run: () => void removeConversation(c) }
    ])
    return <div key={c.id} className="row" data-current={c.id === current || undefined} onContextMenu={e => { e.preventDefault(); menu({ x: e.clientX, y: e.clientY }) }}>
      <button type="button" className="row-main" aria-current={c.id === current || undefined} onClick={() => openConversation(c.id)}>
        {c.pinned && <Icon name="pin" size={12} />}<span className="grow">{c.title}</span>
        {status === 'approval' ? <span className="dot warn" title="Onay bekliyor" /> : status ? <span className="spinner" /> : <small>{ago(c.updatedAt)}</small>}
      </button>
      <IconButton icon="more" label={`${c.title}: işlemler`} size={14} className="row-more" onClick={e => menu(e.currentTarget)} />
    </div>
  }

  return <section className="side-chats">
    <SearchInput id="sohbet-ara" value={query} onChange={setQuery} placeholder="Sohbetlerde ara" />
    <div className="scroll">
      {titles.map(row)}
      {text && hits?.map(h => <button key={h.messageId} type="button" className="hit" onClick={() => openConversation(h.conversationId)}><b>{h.title}{h.archived && ' (arşiv)'}</b><span>{h.snippet}</span></button>)}
      {text && !titles.length && !hits?.length && <p className="faint pad">Sonuç yok</p>}
    </div>
    {!text && count > 0 && <button type="button" className="section-head" onClick={() => setArchived(!archived)}><Icon name={archived ? 'chat' : 'archive'} size={13} />{archived ? 'Sohbetlere dön' : `Arşiv (${count})`}</button>}
  </section>
}
