import { useState } from 'react'
import { providerNames } from '../../../shared/constants/settings.ts'
import type { McpConnector, McpServer } from '../../../shared/types/domain.ts'
import { attempt, Loading, Select } from '../../components/ui.tsx'
import { useQuery } from '../../hooks/use.ts'
import { call } from '../../lib/api.ts'
import { app } from '../../stores/app.ts'

const mcpModes: { value: McpServer['mode']; label: string; hint?: string }[] = [
  { value: 'off', label: 'Kapalı' }, { value: 'ask', label: 'Her çağrıda sor' }, { value: 'read', label: 'Okuyanı sormadan çalıştır', hint: 'Sunucunun "yalnız okur" dediği araçlar' }
]
export function McpPage({ accountsOnly = false }: { accountsOnly?: boolean }) {
  const projectId = app.use(s => s.projectId)
  const [allServers] = useQuery(() => call('mcp.list', { projectId }), [projectId], e => e.type === 'settings')
  const servers = accountsOnly ? allServers?.filter(m => /^https?:\/\//i.test(m.target)) : allServers
  // Açık olanlar sayfa açılınca üste gelir; seçim yaptıkça satırlar yer değiştirmez.
  const [first] = useState(app.use(s => s.settings['mcp.servers']))
  if (!servers) return <Loading />
  return <>{servers.length ? [...servers].sort((a, b) => Number(b.id in first) - Number(a.id in first)).map(m => <McpRow key={m.id} server={m} />) : <p className="faint">{accountsOnly ? 'Araçlarından birine uzak MCP hizmeti eklediğinde burada görünür.' : 'Tanımlı sunucu bulunamadı. Araçlardan birine MCP sunucusu eklediğinde burada görünür.'}</p>}
    <Connectors /></>
}
/** Claude hesabına bağlı hizmetler. Listeyi Claude'a sormak birkaç saniye sürer; sayfanın kalanı onu beklemez. */
function Connectors() {
  const installed = app.use(s => s.providers.some(p => p.id === 'claude' && p.installed))
  const saved = app.use(s => s.settings['mcp.connectors'])
  const [first] = useState(saved)
  const [found, retry] = useQuery(async () => (installed ? await call('mcp.connectors').catch((e: Error) => e.message) : []), [installed])
  if (!installed) return null
  const list = Array.isArray(found) ? found.toSorted((a, b) => Number(b.name in first) - Number(a.name in first) || a.name.localeCompare(b.name, 'tr')) : []
  // Adresi değişen bağlantı görevlerde de kapalıdır; hesaptan kalkan kapatılabilsin diye görünür.
  const modeOf = (c: McpConnector) => (saved[c.name]?.url === c.url ? saved[c.name]!.mode : 'off')
  const gone = found ? Object.keys(saved).filter(name => !list.some(c => c.name === name)) : []
  const ready = list.filter(c => c.ready || modeOf(c) !== 'off')
  const closed = list.filter(c => !ready.includes(c)).map(c => c.name)
  const select = (name: string, value: McpServer['mode']) => <Select label={`${name} bağlantısı`} value={value} options={mcpModes} onChange={mode => void attempt(async () => { await call('mcp.connector', { name, mode }) })} />
  return <><h4>Claude hesabındaki bağlantılar</h4>
    <p className="faint">Yalnız Claude'un yaptığı adımlarda çalışır; Codex ve Antigravity bunları görmez.</p>
    {!found && <Loading />}
    {typeof found === 'string' && <p className="error-text">{found} <button type="button" className="link" onClick={retry}>Yeniden dene</button></p>}
    {ready.map(c => <div key={c.name} className="setting"><span>{c.name}{c.ready
      ? <small>{c.tools} araç, {c.reads} tanesi yalnız okur</small>
      : <small className="error-text">Claude hesabında yeniden oturum istiyor.</small>}</span>{select(c.name, modeOf(c))}</div>)}
    {gone.map(name => <div key={name} className="setting"><span>{name}{Array.isArray(found) && <small className="error-text">Claude hesabında artık yok.</small>}</span>{select(name, saved[name]!.mode)}</div>)}
    {Array.isArray(found) && !list.length && <p className="faint">Claude hesabında bağlantı yok. Claude ayarlarındaki bağlantılar sayfasından eklediğinde burada görünür.</p>}
    {closed.length > 0 && <p className="faint">Oturumu açık olmayanlar: {closed.join(', ')}. Claude ayarlarındaki bağlantılar sayfasından açılır.</p>}</>
}
function McpRow({ server: m }: { server: McpServer }) {
  const projectId = app.use(s => s.projectId)
  const on = m.mode !== 'off'
  const [state, retry] = useQuery(async () => (on ? await call('mcp.check', { projectId, id: m.id }) : null), [on, projectId, m.id])
  const [waiting, setWaiting] = useState(false)
  const login = async () => { setWaiting(true); if (await attempt(() => call('mcp.login', { projectId, id: m.id })) !== false) { setWaiting(false); retry() } }
  const logout = async () => { await attempt(() => call('mcp.logout', { projectId, id: m.id })); retry() }
  return <div className="setting"><span>{m.name}<small className="clamp" title={m.target}>{m.project ? 'Bu proje' : providerNames[m.source]} · {m.target}</small>
    {m.changed && <small className="error-text">Açtıktan sonra tanımı değişti. Komutu denetleyip yeniden aç.</small>}
    {on && (!state ? <small>Bağlanıyor…</small>
      : state.signIn ? <small className="error-text">{waiting ? 'Tarayıcıda açılan sayfada onayla.' : 'Oturum açman gerekiyor.'} <button type="button" className="link" onClick={login}>{waiting ? 'Sayfayı yeniden aç' : 'Tarayıcıda oturum aç'}</button></small>
      : state.error ? <small className="error-text">{state.error} <button type="button" className="link" onClick={retry}>Yeniden dene</button></small>
      : <small>{state.tools} araç, {state.reads} tanesi yalnız okur · Codex ve Antigravity'de her isteğe yaklaşık {state.tokens.toLocaleString('tr-TR')} token ekler{state.signedIn && <> <button type="button" className="link" onClick={logout}>Oturumu sil</button></>}</small>)}</span>
    <Select label={m.name} value={m.mode} options={mcpModes} onChange={mode => void attempt(async () => { await call('mcp.mode', { projectId, id: m.id, mode }) })} /></div>
}
