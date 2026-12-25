import { lazy, Suspense, useState } from 'react'
import type { ProcessInfo } from '../../../shared/types/domain.ts'
import { Icon } from '../../components/icons.tsx'
import { attempt, Button, Empty, IconButton, Loading, Tabs } from '../../components/ui.tsx'
import { useNow } from '../../hooks/use.ts'
import { call } from '../../lib/api.ts'
import { ago, duration } from '../../lib/format.ts'
import { app, currentDraft, editDraft, openConversation, revert, show } from '../../stores/app.ts'
import { showChat } from '../../stores/files.ts'
import { Lines } from '../chat/TaskCard.tsx'

const Terminal = lazy(() => import('./Terminal.tsx'))

export function BottomPanel() {
  const tab = app.use(s => s.bottomTab)
  const processes = app.use(s => s.processes)
  const failed = app.use(s => s.tasks).filter(t => t.status === 'failed')
  return <>
    <Tabs label="Alt panel" value={tab} onChange={bottomTab => app.set({ bottomTab })} tabs={[{ id: 'changes', label: 'Değişiklikler' }, { id: 'terminal', label: 'Terminal' }, { id: 'processes', label: 'İşlemler', badge: processes.filter(p => !p.finishedAt).length }, { id: 'errors', label: 'Hatalar', badge: failed.length }]} />
    {tab === 'changes' ? <ChangeList /> : tab === 'terminal' ? <Suspense fallback={<Loading />}><Terminal /></Suspense> : tab === 'processes' ? <ProcessList items={processes} />
      : !failed.length ? <Empty icon="check" title="Hata yok" /> : <div className="scroll panel-body">{failed.map(t => <div key={t.id} className="row process"><Icon name="alert" /><button type="button" className="row-main" onClick={() => openConversation(t.conversationId)}><span className="grow">{t.title}<small>{t.error}</small></span></button><Button small icon="refresh" onClick={() => attempt(() => call('tasks.retry', { id: t.id }))}>Yeniden dene</Button></div>)}</div>}
  </>
}

const kinds = { task: 'Görev', edit: 'Elle düzenleme', undo: 'Geri alma' }
const states: Record<string, string> = { pending: 'onay bekliyor', applying: 'yazılıyor', applied: '', partial: 'kısmen uygulandı', reverted: 'geri alındı', rejected: 'yazılmadı' }
function ChangeList() {
  const checkpoints = app.use(s => s.checkpoints)
  if (!checkpoints.length) return <Empty icon="diff" title="Değişiklik yok"><p>Her dosya değişikliğinden önce geri dönüş noktası alınır.</p></Empty>
  return <div className="scroll panel-body">{checkpoints.map(c => <div key={c.id} className="row change" data-status={c.status}>
    <button type="button" className="row-main" onClick={() => show({ kind: 'change', checkpointId: c.id })}><span className="grow">{c.name}<small>{[kinds[c.kind], `${c.files.length} dosya`, states[c.status], ago(c.createdAt)].filter(Boolean).join(' · ')}</small></span>
      <Lines file={{ added: c.files.reduce((n, f) => n + f.added, 0), removed: c.files.reduce((n, f) => n + f.removed, 0) }} /></button>
    {c.files.some(f => f.status === 'applied') && <IconButton icon="undo" label="Geri al" onClick={() => revert(c)} />}
  </div>)}</div>
}

function ProcessList({ items }: { items: ProcessInfo[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const now = useNow(items.some(p => !p.finishedAt))
  if (!items.length) return <Empty icon="terminal" title="Çalışan işlem yok"><p>Onayladığın komutlar ve doğrulamalar burada görünür.</p></Empty>
  return <div className="scroll panel-body">{items.map(p => <div key={p.id}>
    <div className="row process">{!p.finishedAt ? <span className="spinner" /> : <Icon name={p.exitCode === 0 ? 'check' : 'alert'} />}
      <button type="button" className="row-main" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}><span className="grow"><code>{p.command}</code><small>{duration((p.finishedAt ?? now) - p.startedAt)}{p.exitCode !== null && ` · çıkış kodu ${p.exitCode}`}</small></span></button>
      {!p.finishedAt && <Button small icon="stop" onClick={() => attempt(() => call('processes.stop', { id: p.id }))}>Durdur</Button>}
      {!!p.exitCode && <Button small onClick={() => { editDraft({ text: `/fix \`${p.command}\` komutu başarısız oldu (kod ${p.exitCode}):\n\n\`\`\`\n${p.output.slice(-4000).trim()}\n\`\`\`\n\n${currentDraft(app.get()).text}`.trim() }); showChat() }}>Asistana sor</Button>}
    </div>
    {(open === p.id || (!p.finishedAt && open === null)) && <pre className="output" tabIndex={0}>{p.output || 'Çıktı yok'}</pre>}</div>)}</div>
}
