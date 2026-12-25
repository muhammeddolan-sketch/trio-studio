import { useState, type KeyboardEvent } from 'react'
import { autoModel } from '../../../shared/models.ts'
import { providerIds, providerNames, type Settings } from '../../../shared/constants/settings.ts'
import type { ProviderId } from '../../../shared/types/domain.ts'
import { Icon, ProviderMark } from '../../components/icons.tsx'
import { attempt, Button, confirm, Dialog, IconButton, Input, Loading, NumberField, Select, Switch, toast } from '../../components/ui.tsx'
import { useQuery } from '../../hooks/use.ts'
import { call } from '../../lib/api.ts'
import { bytes, dateTime } from '../../lib/format.ts'
import { comboFor, comboOf, shortcutDefs, shortcutIds, type ShortcutId } from '../../lib/shortcuts.ts'
import { app, currentProject, saveSetting, show, type SettingsPage } from '../../stores/app.ts'
import { McpPage } from '../extensions/McpPage.tsx'
import { AutonomySelect } from '../projects/Projects.tsx'
import { AgentsPage, TeamsPage } from './Agents.tsx'
import { settingsPages, type Field } from './pages.ts'

export function SettingsDialog({ page }: { page: SettingsPage }) {
  const def = settingsPages[page]
  const reset = async () => { if (await confirm({ title: `${def.label} ayarları sıfırlansın mı?`, action: 'Sıfırla' })) await attempt(() => call('settings.reset', { prefix: def.prefix! }), 'Varsayılan ayarlara dönüldü') }
  return <Dialog title="Ayarlar" size="large" onClose={() => show(null)}>
    <div className="settings">
      <nav aria-label="Ayar bölümleri">{(Object.entries(settingsPages) as [SettingsPage, typeof def][]).map(([id, p]) => <button key={id} type="button" aria-current={id === page || undefined} ref={el => { if (id === page) el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }} onClick={() => show({ kind: 'settings', page: id })}><Icon name={p.icon} /><span>{p.label}</span></button>)}</nav>
      <section key={page} className="scroll">
        <header><h3>{def.label}</h3>{def.prefix && <Button small look="ghost" onClick={reset}>Varsayılana dön</Button>}</header>
        {def.intro && <p className="faint">{def.intro}</p>}
        {page === 'permissions' && <AutonomyRow />}
        {def.fields?.map(f => <FieldRow key={f.key} field={f} />)}
        {page === 'accounts' && <AccountsPage />}
        {page === 'providers' && <ProvidersPage />}
        {page === 'agents' && <AgentsPage />}
        {page === 'teams' && <TeamsPage />}
        {page === 'obsidian' && <ObsidianPage />}
        {page === 'shortcuts' && <ShortcutsPage />}
        {page === 'storage' && <StoragePage />}
        {page === 'about' && <AboutPage />}
        {page === 'appearance' && <div className="setting"><span>Panel yerleşimi</span><Button small onClick={() => saveSetting('appearance.layout', { left: 264, right: 288, bottom: 240, leftOpen: true, rightOpen: true, bottomOpen: false })}>Yerleşimi sıfırla</Button></div>}
      </section>
    </div>
  </Dialog>
}

function AutonomyRow() {
  const project = app.use(currentProject)
  return <div className="setting"><span>Çalışma biçimi<small>{project ? `${project.name} projesi için` : 'Tam veya kısıtlı izin vermek için önce bir proje aç.'}</small></span>
    {project && <AutonomySelect project={project} />}</div>
}

function FieldRow({ field: f }: { field: Field }) {
  const value = app.use(s => s.settings[f.key])
  const save = (next: unknown) => saveSetting(f.key, next as Settings[typeof f.key])
  return <div className="setting"><span>{f.label}{f.hint && <small>{f.hint}</small>}</span>
    {f.type === 'switch' ? <Switch label={f.label} checked={value as boolean} onChange={save} />
      : f.type === 'choice' ? <Select label={f.label} value={value as string | number} options={f.options.map(([value, label, hint]) => ({ value, label, hint }))} onChange={save} />
        : <NumberField label={f.label} value={value as number} min={f.min} max={f.max} unit={f.unit} onSave={save} />}</div>
}

const guides: Record<ProviderId, string> = { claude: 'https://code.claude.com/docs/en/setup', codex: 'https://developers.openai.com/codex/cli/', antigravity: 'https://antigravity.google/docs/cli/install' }
function AccountsPage() {
  const providers = app.use(s => s.providers)
  return <>
    <h4>Yapay zekâ hesapları</h4>
    <p className="faint">Kullanacağın aracın resmi uygulamasında hesabına giriş yap. Trio, kurulu aracı kullanır. Kurulum durumu, hesaba giriş yaptığını göstermez.</p>
    {providerIds.map(id => <div className="setting" key={id}>
      <span>{providerNames[id]}<small>{providers.find(p => p.id === id)?.installed ? 'Kurulu' : 'Bulunamadı'}</small></span>
      <button type="button" className="link" aria-label={providerNames[id] + ' kurulum rehberi'} onClick={() => attempt(() => call('app.external', { url: guides[id] }))}>Kurulum rehberi</button>
    </div>)}
    <Button onClick={() => show({ kind: 'settings', page: 'providers' })}>Araç ve model ayarları</Button>
    <h4>Harici hizmetler</h4>
    <p className="faint">Bağlamak istediğin MCP hizmetini onay isteyecek şekilde aç. Giriş gerekiyorsa “Tarayıcıda oturum aç” bağlantısını seç ve hizmetin sayfasında onayla.</p>
    <McpPage accountsOnly />
  </>
}

function ProvidersPage() {
  const providers = app.use(s => s.providers)
  const settings = app.use(s => s.settings)
  const [busy, setBusy] = useState(false)
  const scan = async () => { setBusy(true); await attempt(async () => { await call('providers.discover') }); setBusy(false) }
  return <>
    <p className="faint">Trio, bilgisayarında kurulu resmi araçları ve onların açık oturumunu kullanır. Oturum bilgisi okunmaz.</p>
    <CoordinatorRow />
    {providerIds.map(id => { const p = providers.find(x => x.id === id); return p && <section key={id} className="provider">
      <header><ProviderMark id={id} /><b>{p.name}</b><small className="grow">{p.installed ? p.version ?? 'kurulu' : <>bulunamadı · <button type="button" className="link" onClick={() => attempt(() => call('app.external', { url: guides[id] }))}>Nasıl kurulur</button></>}</small><Switch label={`${p.name} kullanılsın`} checked={settings[`providers.${id}.enabled`]} onChange={v => saveSetting(`providers.${id}.enabled`, v)} /></header>
      <ModelRow id={id} kind="light" label="Hafif işler" /><ModelRow id={id} kind="medium" label="Orta işler" /><ModelRow id={id} kind="model" label="Ağır işler" /><PathRow id={id} found={p.path} />
    </section> })}
    <FieldRow field={{ key: 'providers.apiKeys', label: 'Ortamdaki API anahtarlarını kullan', hint: 'Kapalıyken istek açık oturumundan yürür. Açarsan kullanım API hesabına yazılabilir', type: 'switch' }} />
    <Button icon="refresh" busy={busy} onClick={scan}>Araçları yeniden tara</Button>
  </>
}
function CoordinatorRow() {
  const providers = app.use(s => s.providers)
  const selected = app.use(s => s.settings['providers.coordinator'])
  const choices = providerIds.flatMap(provider => (providers.find(p => p.id === provider)?.models ?? []).map(model => ({
    value: JSON.stringify([provider, model.id]), label: `${providerNames[provider]} · ${model.name}`, provider, model: model.id
  })))
  const add = (provider: ProviderId, model: string, label: string) => {
    const value = JSON.stringify([provider, model])
    if (!choices.some(choice => choice.value === value)) choices.unshift({ value, label, provider, model })
  }
  add('claude', 'claude-opus-5-6', 'Claude · Opus 5.6')
  add(selected.provider, selected.model, `${providerNames[selected.provider]} · ${selected.model}`)
  return <div className="setting"><span>Ana asistan<small>Varsayılan eforu ortadır. Otomatik görevlerde uzmanlara iş dağıtır ve seçmediğin model ile eforu belirler.</small></span>
    <Select label="Ana asistan modeli" value={JSON.stringify([selected.provider, selected.model])} options={choices} onChange={value => {
      const choice = choices.find(option => option.value === value)
      if (choice) void saveSetting('providers.coordinator', { provider: choice.provider, model: choice.model })
    }} />
  </div>
}
function ModelRow({ id, kind, label }: { id: ProviderId; kind: 'model' | 'medium' | 'light'; label: string }) {
  const models = app.use(s => s.providers).find(p => p.id === id)?.models ?? []
  const value = app.use(s => s.settings[`providers.${id}.${kind}`])
  const auto = autoModel(id, kind === 'model' ? 'heavy' : kind, models)
  const known = !value || models.some(m => m.id === value)
  return <div className="setting"><span>{label}</span><Select label={label} value={value} disabled={!models.length && !value} onChange={v => saveSetting(`providers.${id}.${kind}`, v)}
    options={[{ value: null as string | null, label: auto ? `Otomatik: ${models.find(m => m.id === auto)!.name.replace(/ \([^)]*\)$/, '')}` : 'Aracın kendi ayarı' }, ...(known ? [] : [{ value, label: value! }]), ...models.map(m => ({ value: m.id, label: m.name, hint: m.group }))]} /></div>
}
function PathRow({ id, found }: { id: ProviderId; found: string | null }) {
  const saved = app.use(s => s.settings[`providers.${id}.path`])
  const [text, setText] = useState(saved ?? '')
  const commit = async () => { if ((text.trim() || null) === saved) return; await saveSetting(`providers.${id}.path`, text.trim() || null); await attempt(async () => { await call('providers.discover') }) }
  return <div className="setting"><span>Program yolu{saved && !found && <small className="error-text">Bu yolda dosya yok</small>}</span><Input className="path-input" value={text} placeholder={found ?? 'Kendiliğinden bulunur'} aria-label="Program yolu" onChange={e => setText(e.target.value)} onBlur={commit} /></div>
}

function ObsidianPage() {
  const project = app.use(currentProject)
  const vault = app.use(s => s.settings['obsidian.vault'])
  const [data] = useQuery(async () => ({ ...await call('obsidian.status'), suggested: project ? await call('obsidian.suggest', { projectId: project.id }) : null }), [vault, project?.id])
  if (!data) return <Loading />
  const linked = project?.settings.obsidianPage ?? null
  const link = (obsidianPage: string | null) => attempt(() => call('projects.update', { id: project!.id, settings: { obsidianPage } }))
  return <>
    <FieldRow field={{ key: 'obsidian.enabled', label: 'Kasayı kullan', type: 'switch' }} />
    <div className="setting"><span>Kasa klasörü<small className={vault && !data.ready ? 'error-text' : 'path'} title={vault ?? undefined}>{vault && !data.ready ? data.problem : vault ?? 'Seçilmedi'}</small></span>
      <Button small icon="folder" onClick={() => attempt(async () => { await call('obsidian.pick') })}>{vault ? 'Değiştir' : 'Klasör seç'}</Button></div>
    {project && data.ready && <div className="setting"><span>Takip sayfası<small>{project.name} projesi için</small>
      {!linked && data.suggested && <small>Aynı adlı sayfa var: <button type="button" className="link" onClick={() => link(data.suggested)}>{data.suggested} sayfasını bağla</button></small>}
      {!data.pages.length && <small className="error-text">Projeler klasöründe tip: proje taşıyan sayfa yok</small>}</span>
      <Select label="Projenin sayfası" value={linked} onChange={link} options={[{ value: null as string | null, label: 'Bağlı değil' },
        ...(linked && !data.pages.some(p => p.name === linked) ? [{ value: linked as string | null, label: linked, hint: 'Kasada bulunamadı' }] : []), ...data.pages.map(p => ({ value: p.name as string | null, label: p.name, hint: p.status }))]} /></div>}
    <FieldRow field={{ key: 'obsidian.autoWrite', label: 'Kabul edilen kararları sormadan yaz', hint: 'Kapalıyken Hafıza panelinde onayını bekler. Tam izinli projede sorulmaz.', type: 'switch' }} />
    <FieldRow field={{ key: 'obsidian.qmd', label: 'Görevlerde kasada ara', hint: 'qmd kuruluysa en ilgili iki bilgi göreve eklenir', type: 'switch' }} />
  </>
}

function ShortcutsPage() {
  const custom = app.use(s => s.settings.shortcuts)
  const [recording, setRecording] = useState<ShortcutId | null>(null)
  const record = (e: KeyboardEvent, id: ShortcutId) => {
    if (recording !== id || e.key === 'Tab') return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') { setRecording(null); return }
    const combo = comboOf(e.nativeEvent)
    if (!combo) return
    if (!e.ctrlKey && !e.altKey && !/^F\d+$/.test(e.key)) { toast('Kısayol Ctrl veya Alt içermeli'); return }
    const used = shortcutIds.find(x => x !== id && comboFor(x, custom) === combo)
    if (used) { toast(`${combo} zaten "${shortcutDefs[used][0]}" için kullanılıyor`, 'error'); return }
    const { [id]: _, ...rest } = custom
    void saveSetting('shortcuts', combo === shortcutDefs[id][1] ? rest : { ...rest, [id]: combo })
    setRecording(null)
  }
  return <>{shortcutIds.map(id => <div key={id} className="setting"><span>{shortcutDefs[id][0]}</span>
    <button type="button" className="combo" aria-label={`${shortcutDefs[id][0]}: ${comboFor(id, custom)}, değiştir`} onClick={() => setRecording(id)} onBlur={() => setRecording(null)} onKeyDown={e => record(e, id)}>{recording === id ? 'Tuşlara bas' : <kbd>{comboFor(id, custom)}</kbd>}</button></div>)}
    <div className="setting"><span>Mesaj gönder</span><kbd>Enter</kbd></div><div className="setting"><span>Yeni satır</span><kbd>Shift+Enter</kbd></div></>
}

function StoragePage() {
  const [info, refresh] = useQuery(() => call('storage.info'), [])
  const days = app.use(s => s.settings['storage.checkpointDays'])
  const [busy, setBusy] = useState(false)
  if (!info) return <Loading />
  const backup = async () => { setBusy(true); await attempt(async () => { await call('storage.backup') }, 'Yedek alındı'); setBusy(false); refresh() }
  const clean = async () => { if (await confirm({ title: `${days} günden eski geri dönüş noktaları silinsin mi?`, text: 'Silinen noktalara geri dönülemez. Proje dosyalarına dokunulmaz.', action: 'Sil', danger: true })) { await attempt(async () => { await call('checkpoints.cleanup', { days }) }, 'Temizlendi'); refresh() } }
  const restore = async (name: string, at: number) => { if (await confirm({ title: 'Bu yedeğe dönülsün mü?', text: `${dateTime(at)} sonrasındaki sohbet, hafıza ve ayarlar gider. Şu anki veritabanı kenarda saklanır. Trio yeniden başlar.`, action: 'Yedeğe dön', danger: true })) await attempt(() => call('storage.restore', { name })) }
  return <>
    <div className="setting"><span>Veritabanı<small>{info.dir}</small></span><small>{bytes(info.database)}</small><IconButton icon="open" label="Veri klasörünü aç" onClick={() => attempt(() => call('storage.open'))} /></div>
    <div className="setting"><span>Geri dönüş noktaları<small>{info.checkpoints.checkpoints} nokta · {bytes(info.checkpoints.bytes)}</small></span><Button small onClick={clean}>Eskileri temizle</Button></div>
    <div className="setting"><span>Yedekler</span><Button small busy={busy} onClick={backup}>Şimdi yedekle</Button></div>
    {info.backups.map(b => <div key={b.name} className="setting sub"><span>{dateTime(b.at)}</span><small>{bytes(b.size)}</small><Button small look="ghost" onClick={() => restore(b.name, b.at)}>Geri yükle</Button></div>)}
    {!info.backups.length && <p className="faint">Henüz yedek yok</p>}
  </>
}

function AboutPage() {
  const [info] = useQuery(() => call('app.info'), [])
  const [stats] = useQuery(() => call('app.stats'), [])
  if (!info || !stats) return <Loading />
  return <>{([['Sürüm', info.version + (info.packaged ? '' : ' (geliştirme)')], ['Lisans', 'MIT'], ['Electron', info.electron], ['Node', info.node], ['Bu hafta tamamlanan görev', stats.week], ['Toplam tamamlanan görev', stats.tasks]] as const).map(([k, v]) => <div key={k} className="setting"><span>{k}</span><b>{v}</b></div>)}</>
}
