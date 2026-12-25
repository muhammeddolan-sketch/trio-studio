import { useState } from 'react'
import { providerIds, providerNames } from '../../../shared/constants/settings.ts'
import type { Agent, ProviderId, StepKind, Team, TeamMember } from '../../../shared/types/domain.ts'
import { agentIcons, Icon, isIcon, ProviderMark } from '../../components/icons.tsx'
import { openMenu } from '../../components/popover.tsx'
import { attempt, Button, confirm, IconButton, Input, Select, Switch, Textarea } from '../../components/ui.tsx'
import { call } from '../../lib/api.ts'
import { kindNames } from '../../lib/format.ts'
import { app } from '../../stores/app.ts'

type AgentInput = Omit<Agent, 'id' | 'slug' | 'builtinKey' | 'sort'>
const colors = ['peach', 'amber', 'lime', 'teal', 'sky', 'violet', 'rose', 'slate']
const kinds = (Object.keys(kindNames) as StepKind[]).map(value => ({ value, label: kindNames[value] }))
const blank: AgentInput = { name: '', icon: 'tool', color: 'slate', description: '', provider: null, model: null, fallbackProvider: null, fallbackModel: null, kind: 'code', instructions: '', canWrite: false, priority: 'normal', enabled: true, projectIds: null }

async function reset() {
  if (await confirm({ title: 'Hazır uzmanlar sıfırlansın mı?', text: 'Hazır olanlar ilk haline döner. Kendi eklediklerin kalır.', action: 'Sıfırla' })) await attempt(() => call('agents.reset'), 'Hazır uzmanlar geri yüklendi')
}

export function AgentsPage() {
  const agents = app.use(s => s.agents)
  const [editing, setEditing] = useState<Agent | 'new' | null>(null)
  if (editing) return <AgentForm agent={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
  const remove = async (a: Agent) => { if (await confirm({ title: `"${a.name}" silinsin mi?`, text: a.builtinKey ? 'Hazır uzmanı "Hazır olanlara dön" ile geri getirebilirsin.' : 'Bu uzman ekiplerden de çıkar. Geri alınamaz.', action: 'Sil', danger: true })) await attempt(() => call('agents.remove', { id: a.id })) }
  return <>
    <div className="inline"><Button icon="plus" onClick={() => setEditing('new')}>Yeni uzman</Button><Button look="ghost" onClick={reset}>Hazır olanlara dön</Button></div>
    {agents.map(a => <div key={a.id} className="row agent-row" data-off={!a.enabled || undefined}>
      <button type="button" className="row-main" onClick={() => setEditing(a)}><span className={`tint ${a.color}`}><Icon name={isIcon(a.icon) ? a.icon : 'tool'} /></span><span className="grow">{a.name}<small>{a.description}</small></span><small className="who-label"><ProviderMark id={a.provider} />{a.provider ? providerNames[a.provider] : 'Otomatik'}</small></button>
      <Switch label={`${a.name} etkin`} checked={a.enabled} onChange={enabled => attempt(async () => { await call('agents.update', { id: a.id, patch: { enabled } }) })} />
      <IconButton icon="more" label={`${a.name}: işlemler`} onClick={e => openMenu(e.currentTarget, [{ label: 'Düzenle', icon: 'edit', run: () => setEditing(a) }, { label: 'Kopyala', icon: 'copy', run: () => void attempt(async () => { await call('agents.duplicate', { id: a.id }) }) },
        ...(a.builtinKey === 'chat' ? [] : ['sep' as const, { label: 'Sil', icon: 'trash' as const, danger: true, run: () => void remove(a) }])])} />
    </div>)}
  </>
}

function AgentForm({ agent, onClose }: { agent: Agent | null; onClose: () => void }) {
  const providers = app.use(s => s.providers)
  const projects = app.use(s => s.projects).filter(p => !p.archivedAt)
  const [form, setForm] = useState<AgentInput>(() => {
    if (!agent) return blank
    const { id: _, slug: __, builtinKey: ___, sort: ____, ...rest } = agent
    return rest
  })
  const set = (patch: Partial<AgentInput>) => setForm(f => ({ ...f, ...patch }))
  const models = (id: ProviderId | null) => [{ value: null as string | null, label: 'Varsayılan' }, ...(providers.find(p => p.id === id)?.models ?? []).map(m => ({ value: m.id as string | null, label: m.name, hint: m.group }))]
  const save = () => attempt(async () => { await (agent ? call('agents.update', { id: agent.id, patch: form }) : call('agents.create', form)); onClose() }, 'Uzman kaydedildi')
  return <form className="form" onSubmit={e => { e.preventDefault(); void save() }}>
    <button type="button" className="link back" onClick={onClose}><Icon name="undo" size={13} />Uzmanlar</button>
    <label className="stack"><span>Ad</span><Input autoFocus maxLength={60} value={form.name} onChange={e => set({ name: e.target.value })} /></label>
    <label className="stack"><span>Açıklama</span><Input maxLength={300} value={form.description} onChange={e => set({ description: e.target.value })} /></label>
    <div className="stack"><span>İkon ve renk</span><div className="swatches">{agentIcons.map(i => <button key={i} type="button" className={`tint ${form.color}`} aria-label={`İkon ${i}`} aria-pressed={form.icon === i} onClick={() => set({ icon: i })}><Icon name={i} /></button>)}</div>
      <div className="swatches">{colors.map(c => <button key={c} type="button" className={`color ${c}`} aria-label={`Renk ${c}`} aria-pressed={form.color === c} onClick={() => set({ color: c })} />)}</div></div>
    <div className="pair"><div className="stack"><span>Araç</span><Select label="Araç" value={form.provider} onChange={provider => set({ provider, model: null, ...(!provider || form.fallbackProvider === provider ? { fallbackProvider: null, fallbackModel: null } : {}) })} options={[{ value: null as ProviderId | null, label: 'Otomatik', hint: 'İşe ve kalan kotaya göre', mark: <ProviderMark id={null} /> }, ...providerIds.map(value => ({ value: value as ProviderId | null, label: providerNames[value], mark: <ProviderMark id={value} /> }))]} /></div>
      <div className="stack"><span>Model</span><Select label="Model" disabled={!form.provider} value={form.model} options={models(form.provider)} onChange={model => set({ model })} /></div>
      <div className="stack"><span>Yedek araç</span><Select label="Yedek araç" disabled={!form.provider} value={form.fallbackProvider} onChange={fallbackProvider => set({ fallbackProvider, fallbackModel: null })} options={[{ value: null as ProviderId | null, label: 'Yok' }, ...providerIds.filter(p => p !== form.provider).map(value => ({ value: value as ProviderId | null, label: providerNames[value], mark: <ProviderMark id={value} /> }))]} /></div>
      <div className="stack"><span>Yedek model</span><Select label="Yedek model" disabled={!form.fallbackProvider} value={form.fallbackModel} options={models(form.fallbackProvider)} onChange={fallbackModel => set({ fallbackModel })} /></div>
      <div className="stack"><span>Uzmanlık</span><Select label="Uzmanlık" value={form.kind} options={kinds} onChange={kind => set({ kind })} /></div>
      <div className="stack"><span>Öncelik</span><Select label="Öncelik" value={form.priority} onChange={priority => set({ priority })} options={[{ value: 'low', label: 'Düşük' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'Yüksek' }]} /></div></div>
    <label className="stack"><span>Talimatlar</span><Textarea rows={5} maxLength={8000} value={form.instructions} onChange={e => set({ instructions: e.target.value })} /><small>Yetki ve güvenlik sınırlarını değiştiremez.</small></label>
    <div className="setting"><span>Dosya değiştirebilir</span><Switch label="Dosya değiştirebilir" checked={form.canWrite} onChange={canWrite => set({ canWrite })} /></div>
    <div className="setting"><span>Tüm projelerde kullan</span><Switch label="Tüm projelerde kullan" checked={!form.projectIds} onChange={all => set({ projectIds: all ? null : [] })} /></div>
    {form.projectIds && projects.map(p => <div key={p.id} className="setting sub"><span>{p.name}</span><Switch label={p.name} checked={form.projectIds!.includes(p.id)} onChange={on => set({ projectIds: on ? [...form.projectIds!, p.id] : form.projectIds!.filter(x => x !== p.id) })} /></div>)}
    <div className="inline end"><Button look="ghost" onClick={onClose}>Vazgeç</Button><Button type="submit" look="primary" disabled={!form.name.trim()}>Kaydet</Button></div>
  </form>
}

export function TeamsPage() {
  const teams = app.use(s => s.teams)
  const agents = app.use(s => s.agents)
  const projectId = app.use(s => s.projectId)
  const [wish, setWish] = useState<{ pace: 'fast' | 'solid'; focus: 'code' | 'design' }>({ pace: 'fast', focus: 'code' })
  const suggest = () => attempt(async () => setEditing({ id: null, team: await call('teams.suggest', { projectId: projectId!, ...wish }) }))
  const [editing, setEditing] = useState<{ id: string | null; team: Pick<Team, 'name' | 'description' | 'members'> } | null>(null)
  if (editing) return <TeamForm {...editing} onClose={() => setEditing(null)} />
  const open = (t: Team, copy = false) => setEditing({ id: copy ? null : t.id, team: { name: copy ? `${t.name} (kopya)` : t.name, description: t.description, members: t.members } })
  const remove = async (t: Team) => { if (await confirm({ title: `"${t.name}" ekibi silinsin mi?`, text: 'Uzmanlar silinmez.', action: 'Sil', danger: true })) await attempt(() => call('teams.remove', { id: t.id })) }
  return <>
    <p className="faint">Ekibini uzmanlardan kendin kur veya projene göre önerileni düzenle. Ekibin yokken @ekip ve büyük işler, işe yetecek en küçük ekiple yapılır.</p>
    <section className="provider">
      <header><b className="grow">Benim için kur</b></header>
      <div className="setting"><span>Önceliğin</span><Select label="Önceliğin" value={wish.pace} onChange={pace => setWish({ ...wish, pace })} options={[{ value: 'fast', label: 'Hız', hint: 'Az uzman' }, { value: 'solid', label: 'Sağlamlık', hint: 'Plan ve test de var' }]} /></div>
      <div className="setting"><span>Ağırlık</span><Select label="Ağırlık" value={wish.focus} onChange={focus => setWish({ ...wish, focus })} options={[{ value: 'code', label: 'Kod' }, { value: 'design', label: 'Tasarım' }]} /></div>
      <div className="inline end"><Button look="primary" disabled={!projectId} onClick={suggest}>Ekip öner</Button></div>
    </section>
    <div className="inline"><Button icon="plus" onClick={() => setEditing({ id: null, team: { name: '', description: '', members: [] } })}>Kendin kur</Button></div>
    {teams.map(t => <div key={t.id} className="row agent-row"><button type="button" className="row-main" onClick={() => open(t)}><Icon name="users" /><span className="grow">{t.name}<small>{t.members.filter(m => m.enabled).map(m => agents.find(a => a.id === m.agentId)?.name).filter(Boolean).join(', ')}</small></span></button>
      <IconButton icon="more" label={`${t.name}: işlemler`} onClick={e => openMenu(e.currentTarget, [{ label: 'Düzenle', icon: 'edit', run: () => open(t) }, { label: 'Kopyala', icon: 'copy', run: () => open(t, true) }, 'sep', { label: 'Sil', icon: 'trash', danger: true, run: () => void remove(t) }])} /></div>)}
  </>
}

function TeamForm({ id, team, onClose }: { id: string | null; team: Pick<Team, 'name' | 'description' | 'members'>; onClose: () => void }) {
  const agents = app.use(s => s.agents)
  const [name, setName] = useState(team.name)
  const [description, setDescription] = useState(team.description)
  const [members, setMembers] = useState<TeamMember[]>(team.members)
  const patch = (i: number, next: Partial<TeamMember>) => setMembers(m => m.map((x, n) => (n === i ? { ...x, ...next } : x)))
  // Aşama sırayı belirler; aynı aşamadakiler birlikte çalışır.
  const save = () => attempt(async () => { await call('teams.save', { id, team: { name, description, members } }); onClose() }, 'Ekip kaydedildi')
  const add = (agentId: string) => setMembers(m => [...m, { agentId, kind: agents.find(a => a.id === agentId)!.kind, stage: Math.min(20, (m.at(-1)?.stage ?? 0) + 1), enabled: true }])
  return <form className="form" onSubmit={e => { e.preventDefault(); void save() }}>
    <button type="button" className="link back" onClick={onClose}><Icon name="undo" size={13} />Ekipler</button>
    <label className="stack"><span>Ad</span><Input autoFocus maxLength={60} value={name} onChange={e => setName(e.target.value)} /></label>
    <label className="stack"><span>Açıklama</span><Input maxLength={300} value={description} onChange={e => setDescription(e.target.value)} /></label>
    <div className="stack"><span>Üyeler</span><small>Aynı aşamadaki uzmanlar birlikte çalışır, sonraki aşama öncekini bekler.</small>
      {members.map((m, i) => <div key={i} className="member" data-off={!m.enabled || undefined}>
        <Select label="Aşama" className="stage" value={m.stage} options={Array.from({ length: Math.max(6, m.stage) }, (_, n) => ({ value: n + 1, label: `${n + 1}. aşama` }))} onChange={stage => patch(i, { stage })} />
        <Select label="Uzman" className="grow" value={m.agentId} options={agents.map(a => ({ value: a.id, label: a.name, mark: <ProviderMark id={a.provider} /> }))} onChange={agentId => patch(i, { agentId, kind: agents.find(a => a.id === agentId)!.kind })} />
        <Select label="Görev" value={m.kind} options={kinds} onChange={kind => patch(i, { kind })} />
        <Switch label="Bu adım çalışsın" checked={m.enabled} onChange={enabled => patch(i, { enabled })} /><IconButton icon="trash" size={14} label="Üyeyi çıkar" onClick={() => setMembers(members.filter((_, n) => n !== i))} /></div>)}
      <Button icon="plus" disabled={members.length >= 20} onClick={e => openMenu(e.currentTarget, agents.map(a => ({ label: a.name, hint: a.description, mark: <ProviderMark id={a.provider} />, run: () => add(a.id) })))}>Uzman ekle</Button></div>
    <div className="inline end"><Button look="ghost" onClick={onClose}>Vazgeç</Button><Button type="submit" look="primary" disabled={!name.trim() || !members.some(m => m.enabled)}>Kaydet</Button></div>
  </form>
}
