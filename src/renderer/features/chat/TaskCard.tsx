import { useEffect, useMemo, useState } from 'react'
import { groupSteps, readPlan, stripPlan } from '../../../shared/plan.ts'
import { effortNames } from '../../../shared/models.ts'
import { providerNames } from '../../../shared/constants/settings.ts'
import type { Approval, CheckpointFile, Checkpoint, Task, TaskEvent, TaskStep } from '../../../shared/types/domain.ts'
import { FileIcon, Icon, ProviderMark, type IconName } from '../../components/icons.tsx'
import { attempt, Button, IconButton } from '../../components/ui.tsx'
import { useNow } from '../../hooks/use.ts'
import { call } from '../../lib/api.ts'
import { baseName, duration, kindNames, statusNames } from '../../lib/format.ts'
import { app, loadEvents, revert, setAutonomy, show } from '../../stores/app.ts'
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
  const work = useMemo(() => jobs(task.steps, texts), [task.steps, texts])
  const items = work.flatMap(w => (w.items.length ? w.items.map(i => i.state) : work.length > 1 ? [w.state] : []))
  const latest = live ? events?.findLast(e => describe(e)) : undefined
  const summary = latest && describe(latest)

  return <div className="task" data-status={task.status}>
    <div className="task-head">
      <button type="button" className="task-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {running ? <span className="spinner" /> : <Icon name={task.status === 'succeeded' ? 'check' : task.status === 'failed' ? 'alert' : task.status === 'cancelled' ? 'close' : 'clock'} size={13} />}
        <span>{statusNames[task.status]}{items.length > 1 && ` · ${items.filter(s => s === 'done').length}/${items.length} iş`}{elapsed > 0 && ` · ${duration(elapsed)}`}</span>
        <Icon name="right" size={11} />
      </button>
      {live && summary && !open && <span className="task-now" key={latest!.id}><Icon name={summary.icon} size={12} />{summary.label}{summary.detail && <em>{summary.detail}</em>}</span>}
      {running && <Button small look="ghost" icon="stop" onClick={() => attempt(() => call('tasks.cancel', { id: task.id }))}>Durdur</Button>}
    </div>
    {task.note && task.note !== 'Onayını bekliyor' && <p className="task-note">{task.note}</p>}
    {(live || open) && items.length > 0 && <Jobs work={work} running={running} />}
    {open && <ol className="steps">{task.steps.map(s => <Step key={s.id} step={s} text={said(s, texts)} events={events} now={now} />)}</ol>}
    {open && events && <Events events={events.filter(e => !e.stepId)} />}
    {live && !open && current.map(s => { const spoken = stripPlan(said(s, texts)); return spoken && <Markdown key={s.id} text={items.length ? spoken.split(/\n{2,}/).at(-1)! : spoken} /> })}
  </div>
}

/** Canlı metin seyreltilerek gelir ve son parçası eksik kalabilir; biten adımda kayıtlı metin geçer. */
const said = (s: TaskStep, texts: Record<string, string>) => (s.status === 'running' && texts[s.id]) || s.text

type JobState = 'done' | 'now' | 'todo' | 'bad'
const stateNames: Record<JobState, string> = { done: 'bitti', now: 'yapılıyor', todo: 'bekliyor', bad: 'tamamlanmadı' }

/** Adımları kullanıcının okuyacağı işlere çevirir; maddeler asistanın kendi listesidir, listesi yoksa uydurulmaz. */
function jobs(steps: TaskStep[], texts: Record<string, string>) {
  return groupSteps(steps).map(({ kind, steps: own }, i, all) => {
    const last = own.at(-1)!
    const state: JobState = last.status === 'succeeded' ? 'done' : last.status === 'running' ? 'now' : last.status === 'waiting' ? 'todo' : 'bad'
    const fixing = kind === 'code' && all.slice(0, i).some(g => g.kind === 'review')
    return { id: last.id, label: fixing ? 'Düzeltme' : kindNames[kind], agent: last.agentName, provider: last.provider, state, items: readPlan(own.map(s => said(s, texts))).items }
  })
}

function Jobs({ work, running }: { work: ReturnType<typeof jobs>; running: boolean }) {
  const mark = (state: JobState) => <><span className="job-mark" aria-hidden="true">{state === 'now' && running ? <span className="spinner" /> : state === 'done' ? <Icon name="check" size={13} /> : state === 'bad' ? <Icon name="alert" size={13} /> : <span className="job-empty" />}</span><span className="sr">{stateNames[state]}: </span></>
  return <ul className="jobs" aria-label="Yapılacaklar">{work.map(w => <li key={w.id}>
    {work.length > 1 && <div className="job" data-state={w.state}>{mark(w.state)}<b>{w.label}</b><small>{w.provider && <ProviderMark id={w.provider} />}{w.agent}</small></div>}
    {w.items.length > 0 && <ul className={work.length > 1 ? 'nested' : undefined}>{w.items.map((item, i) => <li key={i} className="job" data-state={item.state}>{mark(item.state)}<span>{item.text}</span></li>)}</ul>}
  </li>)}</ul>
}

function Step({ step, text, events, now }: { step: TaskStep; text: string; events?: TaskEvent[]; now: number }) {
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
      {text && step.status !== 'running' && <button type="button" className="link" onClick={() => setShown(!shown)}>{shown ? 'Gizle' : 'Yanıtı göster'}</button>}
    </div>
    {step.error && <p className="error-text">{step.error}</p>}
    {events && <Events events={events.filter(e => e.stepId === step.id)} />}
    {text && (shown || step.status === 'running') && <div className="step-text"><Markdown text={stripPlan(text)} /></div>}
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
  const choice = task.status === 'approval' ? task.choice : null
  const [busy, setBusy] = useState(false)
  const decide = async (action: () => Promise<unknown>) => {
    setBusy(true)
    try { await attempt(action) } finally { setBusy(false) }
  }
  return <>
    {task.error && <div className="notice bad"><Icon name="alert" /><span className="grow">{task.error}</span></div>}
    {checkpoints.map(c => <Changes key={c.id} checkpoint={c} />)}
    {mine.map(a => <ApprovalCard key={a.id} approval={a} />)}
    {choice && <section className="changes waiting">
      <header><b>{choice.question}</b></header>
      <div className="inline wrap">{choice.options.map((option, index) => <Button key={option} small disabled={busy} look={index === choice.recommended ? 'primary' : 'ghost'}
        onClick={() => decide(() => call('tasks.choose', { id: task.id, stepId: choice.stepId, option: index }))}>{option}{index === choice.recommended && ' (önerilen)'}</Button>)}
        <Button small look="ghost" disabled={busy} onClick={() => act('tasks.cancel')}>Görevi iptal et</Button>
      </div>
    </section>}
    {task.status === 'succeeded' && <div className="inline wrap">
      {task.planReady && <><Button small look="primary" disabled={busy} onClick={() => decide(() => call('tasks.plan', { id: task.id, apply: true }))}>Uygula</Button>
        <Button small look="ghost" disabled={busy} onClick={() => decide(() => call('tasks.plan', { id: task.id, apply: false }))}>Vazgeç</Button></>}
      <Button small look="ghost" icon="refresh" disabled={busy} onClick={() => decide(() => call('tasks.rerun', { id: task.id }))}>Görevi yeniden çalıştır</Button>
    </div>}
    {task.status === 'succeeded' && task.verifySuggestion && <section className="changes">
      <header><b>Otomatik doğrulama önerisi</b></header>
      <p><code>{task.verifySuggestion}</code> sonraki dosya değişikliklerinden sonra çalıştırılsın mı?</p>
      <div className="inline wrap"><Button small disabled={busy} onClick={() => decide(() => call('tasks.verifySuggestion', { id: task.id, approve: true }))}>Etkinleştir</Button>
        <Button small look="ghost" disabled={busy} onClick={() => decide(() => call('tasks.verifySuggestion', { id: task.id, approve: false }))}>Geç</Button></div>
    </section>}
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
  const trust = async () => { setBusy(true); await setAutonomy(a.projectId, 'full'); setBusy(false) }
  const mcp = a.action === 'mcp.call'
  const command = ['command.run', 'package.install', 'package.remove', 'git.push'].includes(a.action)
  // Yalnız tam iznin sonuçlandıracağı soruda çıkar.
  const trustable = app.use(s => s.projects.find(p => p.id === a.projectId)?.settings.autonomy !== 'full') && !!a.taskId && (command || mcp)
  return <section className={`changes waiting${a.risk === 'high' ? ' high' : ''}`} aria-label="Onay isteği">
    <header><Icon name={command ? 'terminal' : mcp ? 'server' : 'info'} /><b className="grow">{a.title}</b>{a.risk === 'high' && <small className="risk">Dikkat</small>}</header>
    {mcp && <p>Asistan bu MCP aracını şu girdiyle çağırmak istiyor. Yaptığını Trio geri alamaz.</p>}
    {a.details.map(d => mcp ? <div key={d} className="command"><code className="scroll">{d}</code></div> : command ? <div key={d} className="command"><code>{d}</code><IconButton icon="copy" size={13} label="Komutu kopyala" onClick={() => void navigator.clipboard.writeText(d)} /></div> : <p key={d}>{d}</p>)}
    <div className="inline end wrap">{trustable && <Button small look="ghost" disabled={busy} onClick={trust}>Tam izin ver</Button>}<Button small look="ghost" disabled={busy} onClick={() => decide(false)}>Reddet</Button>{mcp && <Button small look="ghost" disabled={busy} onClick={() => decide(true, true)}>Bu görevde sorma</Button>}<Button small look="primary" busy={busy} onClick={() => decide(true)}>{command || mcp ? 'Çalıştır' : 'Onayla'}</Button></div>
  </section>
}
