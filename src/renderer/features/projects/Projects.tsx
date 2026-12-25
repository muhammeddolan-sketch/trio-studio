import { useEffect, useState } from 'react'
import type { Project, ProjectSettings } from '../../../shared/types/domain.ts'
import { Icon } from '../../components/icons.tsx'
import { openMenu } from '../../components/popover.tsx'
import { attempt, Button, confirm, Dialog, Empty, IconButton, Input, SearchInput, Select, Switch, Tabs, Textarea } from '../../components/ui.tsx'
import { call, onEvent, type Output } from '../../lib/api.ts'
import { ago, statusNames } from '../../lib/format.ts'
import { app, archiveProject, createProject, currentProject, emptyDraft, openProject, pickProject, relinkProject, setAutonomy, show } from '../../stores/app.ts'
import { prompt } from '../../components/ui.tsx'

const welcomeSteps = [
  ['Trio Studio’ya hoş geldin', 'Claude Code, Codex ve Antigravity ile aynı projede çalışabilirsin. Başlamak için tek bir araç yeterli.'],
  ['Hesaplarını bağla', 'Araç kurulum rehberlerini aç veya harici hizmetlerini bağla. Bunu daha sonra Ayarlar → Hesaplarım bölümünden de yapabilirsin.'],
  ['İlk görevini ver', 'Bir klasör aç veya yeni proje oluştur. Sohbete “Bu projenin yapısını açıkla” yazarak başlayabilirsin.']
]

export function Welcome() {
  const projects = app.use(s => s.projects)
  const [step, setStep] = useState(() => projects.length || localStorage.getItem('welcomeDone') ? -1 : 0)
  const finish = () => {
    localStorage.setItem('welcomeDone', '1')
    setStep(-1)
  }
  const recent = projects.filter(p => !p.archivedAt).sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.openedAt - a.openedAt)
  return <main className="welcome scroll"><div>
    {step >= 0 ? <>
      <small className="faint">Adım {step + 1} / {welcomeSteps.length}</small>
      <h1 aria-live="polite">{welcomeSteps[step][0]}</h1>
      <p>{welcomeSteps[step][1]}</p>
      {step === 1 && <Button icon="users" onClick={() => show({ kind: 'settings', page: 'accounts' })}>Hesaplarım</Button>}
      <div className="welcome-actions">
        <Button disabled={!step} onClick={() => setStep(step - 1)}>Geri</Button>
        <Button look="primary" onClick={() => step === welcomeSteps.length - 1 ? finish() : setStep(step + 1)}>{step === welcomeSteps.length - 1 ? 'Tamamla' : 'İleri'}</Button>
        <Button look="ghost" onClick={finish}>Atla</Button>
      </div>
    </> : <h1>Hangi projeyle başlayalım?</h1>}
    <div className="welcome-actions"><Button look="primary" icon="folder" onClick={pickProject}>Klasör aç</Button><Button icon="folderPlus" onClick={createProject}>Yeni proje</Button></div>
    {recent.length > 0 && <div className="recent">{recent.slice(0, 6).map(p => <ProjectRow key={p.id} project={p} />)}</div>}
    {(recent.length > 6 || projects.some(p => p.archivedAt)) && <button type="button" className="link" onClick={() => show({ kind: 'projects' })}>Tüm projeler</button>}
  </div></main>
}

function ProjectRow({ project: p, summary }: { project: Project; summary?: string }) {
  const activeId = app.use(s => s.projectId)
  const sendTask = async () => {
    const text = (await prompt({ title: `${p.name} için görev`, text: `${p.path} klasöründe bu projenin izinleriyle çalışır. Onayları ve sonucu görmek için hedef projeyi aç.`, label: 'İstek', action: 'Gönder' }))?.trim()
    if (!text) return
    await attempt(async () => {
      const conversation = await call('conversations.create', { projectId: p.id })
      return call('tasks.send', { ...emptyDraft, id: crypto.randomUUID(), conversationId: conversation.id, text, priority: 0, dependsOn: [] })
    }, `${p.name} için görev gönderildi`)
  }
  const open = () => { show(null); void (p.missing ? relinkProject(p.id) : openProject(p.id)) }
  const update = (patch: { favorite?: boolean }) => attempt(() => call('projects.update', { id: p.id, ...patch }))
  const remove = async () => {
    if (await confirm({ title: `"${p.name}" kaydı silinsin mi?`, text: 'Sohbetler, hafıza ve geri dönüş noktaları kalıcı olarak silinir. Klasördeki dosyalara dokunulmaz.', action: 'Kaydı sil', danger: true })) await attempt(() => call('projects.remove', { id: p.id }))
  }
  return <div className="row project">
    <button type="button" className="row-main" onClick={open}><Icon name={p.missing ? 'alert' : 'folder'} /><span className="grow">{p.name}<small>{p.missing ? 'Klasör yerinde değil, seçmek için tıkla' : p.path}</small>{summary && <small title={summary}>{summary}</small>}</span><small>{ago(p.openedAt)}</small></button>
    <IconButton icon="star" className="fav" label={p.favorite ? 'Favoriden çıkar' : 'Favorilere ekle'} active={p.favorite} onClick={() => update({ favorite: !p.favorite })} />
    <IconButton icon="more" label={`${p.name}: işlemler`} onClick={e => openMenu(e.currentTarget, [
      ...(activeId && activeId !== p.id && !p.archivedAt && !p.missing ? [{ label: 'Arka planda görev gönder', run: () => void sendTask() }] : []),
      { label: 'Klasörü yeniden bağla', icon: 'link', run: () => { show(null); void relinkProject(p.id) } },
      p.archivedAt ? { label: 'Arşivden çıkar', icon: 'restore', run: () => void attempt(() => call('projects.restore', { id: p.id }), 'Proje geri yüklendi') } : { label: 'Arşivle', icon: 'archive', run: () => void archiveProject(p) },
      ...(p.archivedAt ? ['sep' as const, { label: 'Kaydı kalıcı sil', icon: 'trash' as const, danger: true, run: () => void remove() }] : [])
    ])} />
  </div>
}

export function ProjectsDialog() {
  const [counts, setCounts] = useState<Output<'tasks.counts'> | null>([])
  useEffect(() => {
    let version = 0
    const refresh = async () => {
      const request = ++version
      const rows = await call('tasks.counts').catch(() => null)
      if (version === request) setCounts(rows)
    }
    const unsubscribe = onEvent(event => {
      if (event.type === 'task') void refresh()
    })
    void refresh()
    return () => {
      version++
      unsubscribe()
    }
  }, [])
  const projects = app.use(s => s.projects)
  const [tab, setTab] = useState<'open' | 'archive'>('open')
  const [query, setQuery] = useState('')
  const lower = (s: string) => s.toLocaleLowerCase('tr')
  const shown = projects.filter(p => !!p.archivedAt === (tab === 'archive') && lower(p.name + p.path).includes(lower(query)))
  return <Dialog title="Projeler" onClose={() => show(null)} footer={<><Button icon="folderPlus" onClick={() => { show(null); void createProject() }}>Yeni proje</Button><Button look="primary" icon="folder" onClick={() => { show(null); void pickProject() }}>Klasör aç</Button></>}>
    <div className="toolbar"><Tabs label="Proje listesi" value={tab} onChange={setTab} tabs={[{ id: 'open', label: 'Açık' }, { id: 'archive', label: 'Arşiv', badge: projects.filter(p => p.archivedAt).length }]} /><SearchInput value={query} onChange={setQuery} placeholder="Proje ara" /></div>
    {!counts && <small role="alert">Görev sayıları alınamadı.</small>}
    {shown.map(p => <ProjectRow key={p.id} project={p} summary={counts?.filter(row => row.projectId === p.id).map(row => `${statusNames[row.status]} (${row.total})`).join(' · ') ?? ''} />)}
    {!shown.length && <Empty icon={tab === 'archive' ? 'archive' : 'folder'} title={query ? 'Eşleşen proje yok' : tab === 'archive' ? 'Arşiv boş' : 'Henüz proje yok'} />}
  </Dialog>
}

/** Projenin izin düzeyi; Proje ayarları ve Ayarlar → Yetkiler aynı seçimi gösterir. */
export function AutonomySelect({ project }: { project: Project }) {
  return <Select label="Çalışma biçimi" value={project.settings.autonomy} onChange={v => void setAutonomy(project.id, v)} options={[
    { value: 'readonly', label: 'Asistan salt okunur', hint: 'Yeni görevler yalnızca inceler. Asistan komutları ve MCP bağlantıları kapalıdır.' },
    { value: 'custom', label: 'Özel', hint: 'Asistan değişiklikleri onay ister. Seçtiğin işlem türleri engellenir.' },
    { value: 'limited', label: 'Kısıtlı izin', hint: 'Yüksek riskli komutlar, dosya silme, push ve MCP işlemleri onay ister.' },
    { value: 'full', label: 'Tam izin', hint: 'Komutlar, silme, push, MCP işlemleri ve Obsidian kaydı sormadan çalışır. Genel yasaklar geçerlidir.' },
    { value: 'inherit', label: 'Genel ayarı kullan' }, { value: 'controlled', label: 'Kontrollü otonom', hint: 'Kodu yazar, geri dönüş noktası alır' }, { value: 'ask', label: 'Her değişiklikte sor' }]} />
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
    <div className="stack"><span>Çalışma biçimi</span><AutonomySelect project={project} /></div>
    {autonomy === 'custom' && <div className="stack"><span>Asistanın engellenen istekleri</span>
      {([['file.create', 'Dosya oluşturma'], ['file.modify', 'Dosya düzenleme'], ['file.delete', 'Dosya silme'], ['command.run', 'Genel komutlar'], ['package.install', 'Paket kurma'], ['package.remove', 'Paket kaldırma'], ['git.push', 'Git push']] as const).map(([action, name]) => {
        const denied = project.settings.denied ?? []
        return <label className="inline" key={action}><Switch label={name} checked={denied.includes(action)} onChange={on => save({ denied: on ? [...denied, action] : denied.filter(a => a !== action) })} />{name}</label>
      })}
      <small>Komutlar türüne göre sınıflandırılır. Onayladığın bir komut dosyalara da yazabilir.</small>
    </div>}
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
