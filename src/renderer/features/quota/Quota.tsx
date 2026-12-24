import { providerNames } from '../../../shared/constants/settings.ts'
import type { QuotaRow, QuotaState } from '../../../shared/types/domain.ts'
import { ProviderMark } from '../../components/icons.tsx'
import { attempt, Button, IconButton } from '../../components/ui.tsx'
import { useNow } from '../../hooks/use.ts'
import { call } from '../../lib/api.ts'
import { dateTime, time, until } from '../../lib/format.ts'
import { app, show } from '../../stores/app.ts'
import { closePopover } from '../../components/popover.tsx'

export function QuotaDetails() {
  const quotas = app.use(s => s.quotas)
  const providers = app.use(s => s.providers)
  const now = useNow(true, 30_000)
  const shown = quotas.filter(q => providers.some(p => p.id === q.provider && p.enabled))
  return <div className="quota">
    <header><b>Kalan limitler</b><IconButton icon="refresh" label="Şimdi yenile" disabled={quotas.some(q => q.status === 'loading')} onClick={() => attempt(() => call('quota.refresh', {}))} /></header>
    {shown.map(q => <Provider key={q.provider} quota={q} now={now} />)}
    <Button look="ghost" small icon="settings" onClick={() => { closePopover(); show({ kind: 'settings', page: 'quota' }) }}>Kota politikası</Button>
  </div>
}

function Provider({ quota, now }: { quota: QuotaState; now: number }) {
  const groups = Map.groupBy(quota.rows, r => r.group)
  return <section>
    <h3><ProviderMark id={quota.provider} />{providerNames[quota.provider]}<small>{quota.status === 'loading' ? 'yenileniyor' : quota.updatedAt ? time(quota.updatedAt) : ''}</small></h3>
    {quota.error && <p className="error-text">{quota.error}</p>}
    {!quota.rows.length && !quota.error && <p className="faint">{quota.status === 'loading' ? 'Okunuyor' : 'Henüz okunmadı'}</p>}
    {[...groups].map(([group, rows]) => <div key={group}>{group && <h4>{group}</h4>}{rows.map(r => <Row key={r.label} row={r} now={now} />)}</div>)}
  </section>
}
function Row({ row, now }: { row: QuotaRow; now: number }) {
  const left = Math.round(row.left)
  return <div className={`meter${left <= 20 ? ' low' : ''}`}>
    <div><span>{row.label}</span><b>%{left} kaldı</b></div>
    <div className="bar" role="meter" aria-label={row.label} aria-valuenow={left} aria-valuemin={0} aria-valuemax={100}><i style={{ transform: `scaleX(${left / 100})` }} /></div>
    <small>%{100 - left} kullanıldı{row.resetAt && ` · ${dateTime(row.resetAt)} (${until(row.resetAt, now)})`}</small>
  </div>
}
