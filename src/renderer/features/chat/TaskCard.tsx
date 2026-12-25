import { useEffect, useMemo, useState } from 'react'
import { effortNames } from '../../../shared/models.ts'
import { providerNames } from '../../../shared/constants/settings.ts'
import type { Approval, CheckpointFile, Checkpoint, Task, TaskEvent, TaskStep } from '../../../shared/types/domain.ts'
import { FileIcon, Icon, ProviderMark, type IconName } from '../../components/icons.tsx'
import { attempt, Button, IconButton } from '../../components/ui.tsx'
import { useNow } from '../../hooks/use.ts'
import { call } from '../../lib/api.ts'
import { baseName, duration, kindNames, statusNames } from '../../lib/format.ts'
import { app, loadEvents, revert, show } from '../../stores/app.ts'
import { Markdown } from './MessageView.tsx'

const toolIcons: Record<string, IconName> = { read: 'eye', search: 'search', edit: 'edit', create: 'filePlus', delete: 'trash', command: 'terminal', mcp: 'server', other: 'tool' }
const toolNames: Record<string, string> = { read: 'Okudu', search: 'Aradı', edit: 'Düzenledi', create: 'Oluşturdu', delete: 'Sildi', command: 'Komut', mcp: 'MCP', other: 'Araç' }
const text = (value: unknown) => (typeof value === 'string' ? value : '')

/** Gerçek olaylardan satır üretir; araç bildirmediyse satır yoktur. */
function describe({ type, data }: TaskEvent): { icon: IconName; label: string; detail?: string; tone?: 'bad' | 'warn' | 'good' } | null {
  switch (type) {
    case 'tool': return { icon: toolIcons[text(data.action)] ?? 'tool', label: toolNames[text(data.action)] ?? 'Araç', detail: text(data.target), tone: /error|fail|denied/.test(text(data.status)) ? 'bad' : undefined }
    case 'context': return data.skill ? { icon: 'book', label: 'Skill verildi', detail: text(data.skill) } : { icon: 'file', label: `${(data.files as unknown[]).length} dosya verildi`, detail: (data.files as (string | { path: string })[]).map(f => baseName(typeof f === 'string' ? f : f.path)).join(', ') }
    case 'switch': return { icon: 'branch', label: text(data.text), tone: 'warn' }
    case 'warning': return { icon: 'alert', label: text(data.text), tone: 'warn' }
    case 'error': return { icon: 'alert', label: text(data.text), tone: 'bad' }
    case 'verify': return { icon: data.exitCode === 0 ? 'check' : 'alert', label: data.exitCode === 0 ? 'Doğrulama geçti' : `Doğrulama başarısız (kod ${data.exitCode})`, detail: text(data.command), tone: data.exitCode === 0 ? 'good' : 'bad' }
    case 'command': return { icon: 'terminal', label: { started: 'Komut başladı', done: 'Komut bitti', failed: `Komut başarısız (kod ${data.exitCode})`, rejected: 'Komut reddedildi' }[text(data.status)] ?? 'Komut', detail: text(data.command), tone: data.status === 'failed' ? 'bad' : undefined }
    case 'change': return (data.files as unknown[]).length ? { icon: 'diff', label: `${(data.files as unknown[]).length} dosya değişti` } : { icon: 'diff', label: 'Dosya değişmedi' }
    case 'stage': return data.text ? { icon: 'clock', label: text(data.text) } : null
    default: return null
  }
}

export function TaskCard({ task, live }: { task: Task; live: boolean }) {
  const texts = app.use(s => s.texts)
  const events = app.use(s => s.events[task.id])
  const [open, setOpen] = useState(false)
  const running = ['preparing', 'running'].includes(task.status)
  const now = useNow(running)
  useEffect(() => { if (open && !events) void loadEvents(task.id) }, [open, events, task.id])
  const elapsed = task.startedAt ? (task.finishedAt ?? now) - task.startedAt : 0
  const current = task.steps.filter(s => s.status === 'running')
  const expanded = open || (live && task.steps.length > 1)
  const latest = live ? events?.findLast(e => describe(e)) : undefined
  const summary = latest && describe(latest)

  return <div className="task" data-status={task.status}>
    <div className="task-head">
      <button type="button" className="task-toggle" aria-expanded={expanded} onClick={() => setOpen(!open)}>
        {running ? <span className="spinner" /> : <Icon name={task.status === 'succeeded' ? 'check' : task.status === 'failed' ? 'alert' : task.status === 'cancelled' ? 'close' : 'clock'} size={13} />}
        <span>{statusNames[task.status]}{task.steps.length > 1 && ` · ${task.steps.filter(s => s.status === 'succeeded').length}/${task.steps.length} adım`}{elapsed > 0 && ` · ${duration(elapsed)}`}</span>
        <Icon name="right" size={11} />
      </button>
      {live && summary && !open && <span className="task-now" key={latest!.id}><Icon name={summary.icon} size={12} />{summary.label}{summary.detail && <em>{summary.detail}</em>}</span>}
      {running && <Button small look="ghost" icon="stop" onClick={() => attempt(() => call('tasks.cancel', { id: task.id }))}>Durdur</Button>}
    </div>
    {task.note && task.note !== 'Onayını bekliyor' && <p className="task-note">{task.note}</p>}
    {expanded && <ol className="steps">{task.steps.map(s => <Step key={s.id} step={s} text={texts[s.id] ?? s.text} events={open ? events : undefined} now={now} team={task.steps.length > 1} live={live} />)}</ol>}
    {open && events && <Events events={events.filter(e => !e.stepId)} />}
    {live && task.steps.length === 1 && current.map(s => <Markdown key={s.id} text={texts[s.id] ?? s.text} />)}
  </div>
}

function Step({ step, text, events, now, team, live }: { step: TaskStep; text: string; events?: TaskEvent[]; now: number; team: boolean; live: boolean }) {
  const [shown, setShown] = useState(false)
  const icon = { waiting: 'clock', running: 'play', succeeded: 'check', failed: 'alert', cancelled: 'close', skipped: 'minus' }[step.status] as IconName
  const tokens = step.usage && step.usage.input + step.usage.output
  return <li data-status={step.status}>
    <div className="step-head">
      {step.status === 'running' ? <span className="spinner" /> : <Icon name={icon} size={13} />}
      <b>{step.agentName}</b><small>{kindNames[step.kind]}</small>
      {step.provider && <small><ProviderMark id={step.provider} />{providerNames[step.provider]}{step.model && ` ${step.model}`}{step.effort && ` · ${effortNames[step.effort].toLocaleLowerCase('tr')} efor`}</small>}
      {step.startedAt && <small>{duration((step.finishedAt ?? now) - step.startedAt)}</small>}
      {!!tokens && <small title={`Girdi ${step.usage!.input}, önbellek ${step.usage!.cached}, çıktı ${step.usage!.output}`}>{tokens.toLocaleString('tr-TR')} token</small>}
      {team && text && step.status !== 'running' && <button type="button" className="link" onClick={() => setShown(!shown)}>{shown ? 'Gizle' : 'Yanıtı göster'}</button>}
    </div>
    {step.error && <p className="error-text">{step.error}</p>}
    {events && <Events events={events.filter(e => e.stepId === step.id)} />}
    {team && text && (shown || (live && step.status === 'running')) && <div className="step-text"><Markdown text={text} /></div>}
  </li>
}

const Events = ({ events }: { events: TaskEvent[] }) => <ul className="events">{events.map(e => {
  const d = describe(e)
  return d && <li key={e.id} className={d.tone}><Icon name={d.icon} size={12} /><span>{d.label}</span>{d.detail && <code title={d.detail}>{d.detail}</code>}</li>
})}</ul>

/** Görevin sonucu: değişen dosyalar, bekleyen kararlar ve hatadan çıkış. */
export function TaskOutcome({ task }: { task: Task }) {
  const all = app.use(s => s.checkpoints)
  const approvals = app.use(s => s.approvals)
  const checkpoints = useMemo(() => all.filter(c => c.taskId === task.id && c.kind === 'task'), [all, task.id])
  const mine = approvals.filter(a => a.taskId === task.id && !a.action.startsWith('file.'))
  const act = (channel: 'tasks.retry' | 'tasks.resume' | 'tasks.cancel') => attempt(() => call(channel, { id: task.id }))
  return <>
    {task.error && <div className="notice bad"><Icon name="alert" /><span className="grow">{task.error}</span></div>}
    {checkpoints.map(c => <Changes key={c.id} checkpoint={c} />)}
    {mine.map(a => <ApprovalCard key={a.id} approval={a} />)}
    {['failed', 'cancelled', 'quota', 'paused', 'recovery'].includes(task.status) && <div className="inline wrap">
      {['failed', 'cancelled'].includes(task.status) ? <Button small icon="refresh" onClick={() => act('tasks.retry')}>Yeniden dene</Button>
        : <><Button small icon="play" onClick={() => act('tasks.resume')}>{task.status === 'quota' ? 'Şimdi dene' : 'Sürdür'}</Button><Button small look="ghost" onClick={() => act('tasks.cancel')}>İptal et</Button></>}
    </div>}
  </>
}

export const fileStatus: Record<CheckpointFile['status'], string> = { pending: 'bekliyor', applied: '', rejected: 'yazılmadı', reverted: 'geri alındı', conflict: 'çakışma' }
export const Lines = ({ file }: { file: Pick<CheckpointFile, 'added' | 'removed'> }) => <span className="lines">{file.added > 0 && <b className="plus">+{file.added}</b>}{file.removed > 0 && <b className="minus">−{file.removed}</b>}</span>

function Changes({ checkpoint: c }: { checkpoint: Checkpoint }) {
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const waiting = c.files.filter(f => f.status === 'pending')
  const conflicts = c.files.filter(f => f.status === 'conflict').length
  const applied = c.files.some(f => f.status === 'applied')
  const act = async (channel: 'checkpoints.apply' | 'checkpoints.reject') => {
    setBusy(true)
    await attempt(async () => { await (channel === 'checkpoints.apply' ? call(channel, { id: c.id, force: false }) : call(channel, { id: c.id })) })
    setBusy(false)
  }
  return <section className={`changes${waiting.length || conflicts ? ' waiting' : ''}`} aria-label="Dosya değişiklikleri">
    <header><b>{waiting.length ? `${waiting.length} dosya onayını bekliyor` : conflicts ? `${conflicts} dosyada çakışma` : `${c.files.length} dosya`}</b><span className="grow" />
      {!waiting.length && !conflicts && applied && <Button small look="ghost" icon="undo" onClick={() => revert(c)}>Geri al</Button>}
      <Button small icon="diff" onClick={() => show({ kind: 'change', checkpointId: c.id })}>İncele</Button>
      {waiting.length > 0 && <><Button small look="ghost" disabled={busy} onClick={() => act('checkpoints.reject')}>Reddet</Button><Button small look="primary" busy={busy} onClick={() => act('checkpoints.apply')}>Uygula</Button></>}
    </header>
    {c.files.slice(0, all ? undefined : 5).map(f => <button key={f.id} type="button" className="change-row" data-status={f.status} title={f.path} onClick={() => show({ kind: 'change', checkpointId: c.id, fileId: f.id })}>
      <FileIcon name={f.path} /><span className="grow">{f.path}</span><small>{fileStatus[f.status] || { create: 'yeni', delete: 'silindi', modify: '' }[f.action]}</small><Lines file={f} /></button>)}
    {c.files.length > 5 && <button type="button" className="link" onClick={() => setAll(!all)}>{all ? 'Daha az' : `${c.files.length - 5} dosya daha`}</button>}
  </section>
}

export function ApprovalCard({ approval: a }: { approval: Approval }) {
  const [busy, setBusy] = useState(false)
  const decide = async (approved: boolean, always = false) => { setBusy(true); await attempt(() => call('approvals.decide', { id: a.id, approved, always })); setBusy(false) }
  const mcp = a.action === 'mcp.call'
  const command = ['command.run', 'package.install', 'package.remove', 'git.push'].includes(a.action)
  return <section className={`changes waiting${a.risk === 'high' ? ' high' : ''}`} aria-label="Onay isteği">
    <header><Icon name={command ? 'terminal' : mcp ? 'server' : 'info'} /><b className="grow">{a.title}</b>{a.risk === 'high' && <small className="risk">Dikkat</small>}</header>
    {mcp && <p>Asistan bu MCP aracını şu girdiyle çağırmak istiyor. Yaptığını Trio geri alamaz.</p>}
    {a.details.map(d => mcp ? <div key={d} className="command"><code className="scroll">{d}</code></div> : command ? <div key={d} className="command"><code>{d}</code><IconButton icon="copy" size={13} label="Komutu kopyala" onClick={() => void navigator.clipboard.writeText(d)} /></div> : <p key={d}>{d}</p>)}
    <div className="inline end"><Button small look="ghost" disabled={busy} onClick={() => decide(false)}>Reddet</Button>{mcp && <Button small look="ghost" disabled={busy} onClick={() => decide(true, true)}>Bu görevde sorma</Button>}<Button small look="primary" busy={busy} onClick={() => decide(true)}>{command || mcp ? 'Çalıştır' : 'Onayla'}</Button></div>
  </section>
}
