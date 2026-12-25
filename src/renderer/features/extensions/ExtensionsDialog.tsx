import { useState } from 'react'
import type { Skill } from '../../../shared/types/domain.ts'
import { attempt, Button, confirm, Dialog, IconButton, Input, Loading, Switch, Tabs, toast } from '../../components/ui.tsx'
import { useQuery } from '../../hooks/use.ts'
import { call } from '../../lib/api.ts'
import { app, saveSetting, show, type ExtensionsTab } from '../../stores/app.ts'
import { McpPage } from './McpPage.tsx'

const maxAuto = 40

export function ExtensionsDialog({ tab }: { tab: ExtensionsTab }) {
  return <Dialog title="Eklentiler" size="large" onClose={() => show(null)}>
    <Tabs label="Eklentiler" value={tab} onChange={tab => show({ kind: 'extensions', tab })} tabs={[{ id: 'skills', label: "Skill'ler" }, { id: 'plugins', label: 'Eklentiler' }, { id: 'mcp', label: 'Bağlantılar' }]} />
    <section key={tab} className="extensions scroll">
      {tab === 'skills' && <SkillsPage />}
      {tab === 'plugins' && <PluginsPage />}
      {tab === 'mcp' && <><p className="faint">Claude, Codex ve Antigravity'de tanımladığın ve eklentilerinden gelen MCP sunucuları. Burada açtığını hangi asistan çalışırsa çalışsın kullanabilir. Sunucuların yaptığını Trio geri alamaz; bu yüzden hepsi kapalı başlar.</p><McpPage /></>}
    </section>
  </Dialog>
}

const sources: Record<Skill['source'], string> = { claude: 'Claude', agents: 'Ortak (.agents)', codex: 'Codex', gemini: 'Antigravity', trio: 'Trio\'dan eklendi', project: 'Bu proje', plugin: 'Eklenti' }

function SkillsPage() {
  const projectId = app.use(s => s.projectId)
  const auto = app.use(s => s.settings['skills.auto'])
  // Açık olanlar sayfa açılınca üste gelir; işaretledikçe satırlar yer değiştirmez.
  const [skills, reload] = useQuery(async () => (await call('skills.list', { projectId })).sort((a, b) => Number(auto.includes(b.id)) - Number(auto.includes(a.id))), [projectId])
  const [query, setQuery] = useState('')
  const [reading, setReading] = useState<Skill | null>(null)
  if (!skills) return <Loading />
  const wanted = query.trim().toLocaleLowerCase('tr')
  const shown = skills.filter(k => `${k.name} ${k.description}`.toLocaleLowerCase('tr').includes(wanted))
  const added = (names: string[]) => { if (!names.length) return; toast(`${names.join(', ')} eklendi. Metnini okuyup açabilirsin.`, 'success'); setQuery(names.length === 1 ? names[0]! : ''); reload() }
  const remove = async (k: Skill) => { if (await confirm({ title: `${k.name} silinsin mi?`, action: 'Sil', danger: true })) { await attempt(() => call('skills.remove', { projectId, id: k.id })); reload() } }
  return <>
    <p className="faint">Mesajın başına / yazıp seçtiğin skill o görevde kullanılır. Burada açtıklarını Claude, Codex ve Antigravity uygun görürse kendisi kullanır. Açık her skill isteklere yük ekler; yalnız işine yarayanları aç.</p>
    <AddSkill onAdded={added} />
    {skills.length > 0 && <Input aria-label="Skill ara" placeholder={`${skills.length} skill içinde ara`} value={query} onChange={e => setQuery(e.target.value)} />}
    {shown.map(k => <div key={k.id} className="setting"><span>{k.name}<small className="clamp" title={k.description}>{sources[k.source]}{k.description && ` · ${k.description}`}</small></span>
      <IconButton icon="eye" label={`${k.name}: metnini oku`} onClick={() => setReading(k)} />
      {k.source === 'trio' && <IconButton icon="trash" label={`${k.name}: sil`} onClick={() => void remove(k)} />}
      {k.manual ? <small>Yalnız / ile</small> : <Switch label={`${k.name}: kendiliğinden kullanılsın`} checked={auto.includes(k.id)} onChange={on => saveSetting('skills.auto', on ? [...auto, k.id] : auto.filter(d => d !== k.id))} />}</div>)}
    {!shown.length && <p className="faint">{skills.length ? 'Eşleşen skill yok' : 'Skill bulunamadı. Klasörden veya GitHub\'dan ekleyebilirsin.'}</p>}
    {reading && <SkillText skill={reading} onClose={() => setReading(null)} />}
  </>
}

function SkillText({ skill, onClose }: { skill: Skill; onClose: () => void }) {
  const projectId = app.use(s => s.projectId)
  const [text] = useQuery(() => call('skills.read', { projectId, id: skill.id }), [skill.id])
  return <Dialog title={skill.name} onClose={onClose}>{text === undefined ? <Loading /> : <pre className="skill-text scroll">{text}</pre>}</Dialog>
}

function AddSkill({ onAdded }: { onAdded: (names: string[]) => void }) {
  const [url, setUrl] = useState('')
  const [found, setFound] = useState<{ path: string; name: string }[] | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async (work: () => Promise<void>) => { setBusy(true); await attempt(work); setBusy(false) }
  const install = async (k: { path: string; name: string }) => onAdded(await call('skills.addGithub', { url, path: k.path, name: k.name }))
  const find = () => run(async () => {
    const list = await call('skills.find', { url })
    if (!list.length) throw new Error('Bu bağlantıda SKILL.md bulunamadı.')
    if (list.length === 1) await install(list[0]!)
    else setFound(list)
  })
  return <>
    <form className="inline" onSubmit={e => { e.preventDefault(); void find() }}>
      <Input aria-label="GitHub bağlantısı" className="grow" placeholder="https://github.com/kişi/depo" value={url} onChange={e => { setUrl(e.target.value); setFound(null) }} />
      <Button type="submit" busy={busy} disabled={!url.trim()}>GitHub'dan ekle</Button>
      <Button icon="folder" disabled={busy} onClick={() => run(async () => onAdded(await call('skills.addFolder')))}>Klasörden ekle</Button>
    </form>
    {found && <><h4>Depoda {found.length} skill var</h4>{found.map(k => <div key={k.path} className="setting"><span>{k.name}<small>{k.path}</small></span><Button small disabled={busy} onClick={() => run(() => install(k))}>{`${k.name} ekle`}</Button></div>)}</>}
  </>
}

/** Eklentinin yalnız skill'leri ve sunucuları kullanılır; kancaları ve komutları Trio'da çalışmaz. */
function PluginsPage() {
  const projectId = app.use(s => s.projectId)
  const auto = app.use(s => s.settings['skills.auto'])
  const [skills] = useQuery(() => call('skills.list', { projectId }), [projectId])
  const [servers] = useQuery(() => call('mcp.list', { projectId }), [projectId], e => e.type === 'settings')
  const [busy, setBusy] = useState(false)
  if (!skills || !servers) return <Loading />
  const names = [...new Set([...skills.filter(k => k.source === 'plugin'), ...servers.filter(m => m.name.includes(':'))].map(x => x.name.split(':')[0]!))].sort((a, b) => a.localeCompare(b, 'tr'))
  const toggle = async (own: Skill[], mcp: typeof servers, on: boolean) => {
    const ids = own.map(k => k.id)
    const next = on ? [...new Set([...auto, ...ids])] : auto.filter(id => !ids.includes(id))
    if (next.length > maxAuto) { toast(`En çok ${maxAuto} skill açık olabilir. Bu eklentiyle ${next.length} oluyor.`); return }
    setBusy(true)
    await attempt(async () => {
      if (ids.length) await saveSetting('skills.auto', next)
      for (const m of mcp) if ((m.mode !== 'off') !== on) await call('mcp.mode', { projectId, id: m.id, mode: on ? 'ask' : 'off' })
    })
    setBusy(false)
  }
  return <>
    <p className="faint">Claude Code ve Antigravity'de kurulu eklentilerin. Açınca skill'lerini üç asistan da kullanabilir, bağlantıları her çağrıda sorar. Kancaları ve komutları Trio'da çalışmaz.</p>
    {names.map(name => {
      const all = skills.filter(k => k.source === 'plugin' && k.name.startsWith(`${name}:`))
      const own = all.filter(k => !k.manual)
      const mcp = servers.filter(m => m.name.startsWith(`${name}:`))
      const on = own.some(k => auto.includes(k.id)) || mcp.some(m => m.mode !== 'off')
      const parts = [all.length && `${all.length} skill`, mcp.length && `${mcp.length} bağlantı`].filter(Boolean).join(', ')
      const list = [...all, ...mcp].map(x => x.name.slice(name.length + 1)).join(', ')
      return <div key={name} className="setting"><span>{name}<small className="clamp" title={list}>{parts} · {list}</small></span>
        {own.length + mcp.length ? <Switch label={`${name} eklentisi`} checked={on} disabled={busy} onChange={v => void toggle(own, mcp, v)} /> : <small>Yalnız / ile</small>}</div>
    })}
    {!names.length && <p className="faint">Skill veya bağlantı içeren eklenti bulunamadı. Claude Code'a eklenti kurunca burada görünür.</p>}
  </>
}
