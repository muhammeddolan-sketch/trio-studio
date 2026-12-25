import { useMemo } from 'react'
import { Brand, Icon } from '../components/icons.tsx'
import { openPopover } from '../components/popover.tsx'
import { attempt, Button, IconButton } from '../components/ui.tsx'
import { QuotaDetails } from '../features/quota/Quota.tsx'
import { activeStatuses, busyStatuses } from '../lib/format.ts'
import { call } from '../lib/api.ts'
import { app, currentProject, show } from '../stores/app.ts'
import { toggle, type Mode } from './Shell.tsx'

export function Titlebar({ mode }: { mode: Mode }) {
  const project = app.use(currentProject)
  const quotas = app.use(s => s.quotas)
  const providers = app.use(s => s.providers)
  const layout = app.use(s => s.settings['appearance.layout'])
  const overlay = app.use(s => s.overlay)
  const tasks = app.use(s => s.tasks)
  const low = useMemo(() => {
    const left = quotas.filter(q => providers.some(p => p.id === q.provider && p.enabled && p.installed)).flatMap(q => q.rows.map(r => r.left))
    return left.length ? Math.floor(Math.min(...left)) : null
  }, [quotas, providers])
  const busy = tasks.some(t => busyStatuses.includes(t.status))
  const update = app.use(s => s.update)
  const active = tasks.filter(t => activeStatuses.includes(t.status)).length

  return <header className="titlebar">
    <Brand /><b className="brand-name">Trio Studio</b>
    {project && <span className="title-project" title={project.path}>{project.name}</span>}
    <span className="grow" />
    <button type="button" className="whats-new" onClick={() => show({ kind: 'changelog' })}>Ne eklendi?</button>
    <span className="grow" />
    {update && <Button small look="primary" className="update" data-tip={`Trio Studio ${update} hazır. Basınca kurulur ve Trio yeniden açılır.`} onClick={() => attempt(async () => { await call('app.update') })}>Güncelle</Button>}
    {active > 0 && project && <button type="button" className="pill" onClick={() => { app.set({ rightTab: 'tasks' }); if (mode === 'wide' ? !layout.rightOpen : mode === 'mid' ? !overlay : true) toggle('right', mode) }}>{busy ? <span className="spinner" /> : <span className="dot warn" />}{active}<span className="wide-only"> görev</span></button>}
    <button type="button" className={`pill${low !== null && low <= 20 ? ' low' : ''}`} aria-label={`Limitler, en düşük kalan ${low === null ? 'bilinmiyor' : `yüzde ${low}`}`} data-tip="Kalan limitler" onClick={e => openPopover(e.currentTarget, <QuotaDetails />, { width: 340, label: 'Kalan limitler' })}>
      <Icon name="gauge" size={15} /><b>{low === null ? '–' : `%${low}`}</b></button>
    {project && mode !== 'narrow' && <>
      <IconButton icon="left" label="Sol panel (Ctrl+B)" active={layout.leftOpen} onClick={() => toggle('left', mode)} />
      <IconButton icon="bottom" label="Alt panel (Ctrl+J)" active={layout.bottomOpen} onClick={() => toggle('bottom', mode)} />
      <IconButton icon="rightPanel" label="Sağ panel (Ctrl+Shift+B)" active={mode === 'mid' ? overlay : layout.rightOpen} onClick={() => toggle('right', mode)} />
    </>}
    <IconButton icon="settings" label="Ayarlar" onClick={() => show({ kind: 'settings', page: 'general' })} />
  </header>
}
