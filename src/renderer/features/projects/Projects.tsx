import { useState } from 'react'
import type { Project, ProjectSettings } from '../../../shared/types/domain.ts'
import { Icon } from '../../components/icons.tsx'
import { openMenu } from '../../components/popover.tsx'
import { attempt, Button, confirm, Dialog, Empty, IconButton, Input, SearchInput, Select, Switch, Tabs, Textarea } from '../../components/ui.tsx'
import { call } from '../../lib/api.ts'
import { ago } from '../../lib/format.ts'
import { app, archiveProject, createProject, currentProject, openProject, pickProject, relinkProject, show } from '../../stores/app.ts'

export function Welcome() {
  const projects = app.use(s => s.projects)
  const recent = projects.filter(p => !p.archivedAt).sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.openedAt - a.openedAt)
  return <main className="welcome scroll"><div>
    <h1>Hangi projeyle başlayalım?</h1>
    <div className="welcome-actions"><Button look="primary" icon="folder" onClick={pickProject}>Klasör aç</Button><Button icon="folderPlus" onClick={createProject}>Yeni proje</Button></div>
    {recent.length > 0 && <div className="recent">{recent.slice(0, 6).map(p => <ProjectRow key={p.id} project={p} />)}</div>}
    {(recent.length > 6 || projects.some(p => p.archivedAt)) && <button type="button" className="link" onClick={() => show({ kind: 'projects' })}>Tüm projeler</button>}
  </div></main>
}

function ProjectRow({ project: p }: { project: Project }) {
  const open = () => { show(null); void (p.missing ? relinkProject(p.id) : openProject(p.id)) }
  const update = (patch: { favorite?: boolean }) => attempt(() => call('projects.update', { id: p.id, ...patch }))
  const remove = async () => {
    if (await confirm({ title: `"${p.name}" kaydı silinsin mi?`, text: 'Sohbetler, hafıza ve geri dönüş noktaları kalıcı olarak silinir. Klasördeki dosyalara dokunulmaz.', action: 'Kaydı sil', danger: true })) await attempt(() => call('projects.remove', { id: p.id }))
  }
  return <div className="row project">
    <button type="button" className="row-main" onClick={open}><Icon name={p.missing ? 'alert' : 'folder'} /><span className="grow">{p.name}<small>{p.missing ? 'Klasör yerinde değil, seçmek için tıkla' : p.path}</small></span><small>{ago(p.openedAt)}</small></button>
    <IconButton icon="star" className="fav" label={p.favorite ? 'Favoriden çıkar' : 'Favorilere ekle'} active={p.favorite} onClick={() => update({ favorite: !p.favorite })} />
    <IconButton icon="more" label={`${p.name}: işlemler`} onClick={e => openMenu(e.currentTarget, [
      { label: 'Klasörü yeniden bağla', icon: 'link', run: () => { show(null); void relinkProject(p.id) } },
      p.archivedAt ? { label: 'Arşivden çıkar', icon: 'restore', run: () => void attempt(() => call('projects.restore', { id: p.id }), 'Proje geri yüklendi') } : { label: 'Arşivle', icon: 'archive', run: () => void archiveProject(p) },
      ...(p.archivedAt ? ['sep' as const, { label: 'Kaydı kalıcı sil', icon: 'trash' as const, danger: true, run: () => void remove() }] : [])
    ])} />
  </div>
}

export function ProjectsDialog() {
  const projects = app.use(s => s.projects)
  const [tab, setTab] = useState<'open' | 'archive'>('open')
  const [query, setQuery] = useState('')
  const lower = (s: string) => s.toLocaleLowerCase('tr')
  const shown = projects.filter(p => !!p.archivedAt === (tab === 'archive') && lower(p.name + p.path).includes(lower(query)))
  return <Dialog title="Projeler" onClose={() => show(null)} footer={<><Button icon="folderPlus" onClick={() => { show(null); void createProject() }}>Yeni proje</Button><Button look="primary" icon="folder" onClick={() => { show(null); void pickProject() }}>Klasör aç</Button></>}>
    <div className="toolbar"><Tabs label="Proje listesi" value={tab} onChange={setTab} tabs={[{ id: 'open', label: 'Açık' }, { id: 'archive', label: 'Arşiv', badge: projects.filter(p => p.archivedAt).length }]} /><SearchInput value={query} onChange={setQuery} placeholder="Proje ara" /></div>
    {shown.map(p => <ProjectRow key={p.id} project={p} />)}
    {!shown.length && <Empty icon={tab === 'archive' ? 'archive' : 'folder'} title={query ? 'Eşleşen proje yok' : tab === 'archive' ? 'Arşiv boş' : 'Henüz proje yok'} />}
  </Dialog>
}

export function ProjectDialog() {
  const project = app.use(currentProject)
  const [name, setName] = useState(project?.name ?? '')
  const [excludes, setExcludes] = useState(project?.settings.excludes.join('\n') ?? '')
  const [command, setCommand] = useState('')
  if (!project) return null
  const save = (settings: Partial<ProjectSettings>) => attempt(() => call('projects.update', { id: project.id, settings }))
  const { verify, autonomy } = project.settings
  const saveName = () => { if (name.trim() && name.trim() !== project.name) void attempt(() => call('projects.update', { id: project.id, name: name.trim() })) }
  const saveExcludes = () => {
    const next = excludes.split('\n').map(x => x.trim()).filter(Boolean)
    if (next.join('\n') !== project.settings.excludes.join('\n')) void save({ excludes: next })
  }
  return <Dialog title="Proje ayarları" onClose={() => { saveName(); saveExcludes(); show(null) }}>
    <label className="stack"><span>Ad</span><Input value={name} onChange={e => setName(e.target.value)} onBlur={saveName} /></label>
    <div className="stack"><span>Klasör</span><div className="inline"><code className="grow path">{project.path}</code><Button small icon="link" onClick={() => { show(null); void relinkProject(project.id) }}>Yeniden bağla</Button></div></div>
    <div className="stack"><span>Çalışma biçimi</span><Select label="Çalışma biçimi" value={autonomy} onChange={v => save({ autonomy: v })} options={[
      { value: 'inherit', label: 'Genel ayarı kullan' }, { value: 'controlled', label: 'Kontrollü otonom', hint: 'Kodu yazar, geri dönüş noktası alır' }, { value: 'ask', label: 'Her değişiklikte sor' }]} /></div>
    <label className="stack"><span>Hariç tutulanlar</span><Textarea rows={3} value={excludes} placeholder={'Her satıra bir kural, örneğin:\nveri/\n*.csv'} onChange={e => setExcludes(e.target.value)} onBlur={saveExcludes} /><small>.gitignore kuralları ve gizli dosyalar zaten dışarıda.</small></label>
    <div className="stack"><span>Doğrulama komutları</span><small>Onayladığın komutlar proje klasöründe çalışır. Kendiliğinden açıksa her kod değişikliğinden sonra çalışır.</small>
      {verify.map(v => <div key={v.id} className="inline"><code className="grow path">{v.command}</code><small>Kendiliğinden</small><Switch checked={v.auto} label={`${v.command}: kendiliğinden çalıştır`} onChange={auto => save({ verify: verify.map(x => (x.id === v.id ? { ...x, auto } : x)) })} />
        <IconButton icon="play" label="Şimdi çalıştır" onClick={() => attempt(async () => { await call('processes.verify', { projectId: project.id, commandId: v.id }); app.set({ bottomTab: 'processes' }) }, 'Komut başladı, çıktısı alt panelde')} />
        <IconButton icon="trash" label="Komutu kaldır" onClick={() => save({ verify: verify.filter(x => x.id !== v.id) })} /></div>)}
      <form className="inline" onSubmit={e => { e.preventDefault(); if (command.trim()) void save({ verify: [...verify, { id: crypto.randomUUID(), command: command.trim(), approved: true, auto: true }] }).then(() => setCommand('')) }}>
        <Input className="grow" value={command} placeholder="npm test" aria-label="Yeni doğrulama komutu" onChange={e => setCommand(e.target.value)} /><Button type="submit" disabled={!command.trim()}>Onayla ve ekle</Button></form>
    </div>
  </Dialog>
}
