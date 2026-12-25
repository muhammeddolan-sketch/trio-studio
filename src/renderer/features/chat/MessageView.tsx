import { memo, useMemo, useState, type MouseEvent } from 'react'
import { providerNames } from '../../../shared/constants/settings.ts'
import { isShellLanguage } from '../../../shared/shell.ts'
import type { Message, Task } from '../../../shared/types/domain.ts'
import { FileIcon, Icon, ProviderMark } from '../../components/icons.tsx'
import { attempt, Button, confirm, IconButton, Textarea, toast } from '../../components/ui.tsx'
import { call } from '../../lib/api.ts'
import { activeStatuses, baseName, busyStatuses, time } from '../../lib/format.ts'
import { renderMarkdown } from '../../lib/markdown.ts'
import { forkMessage, runInTerminal } from '../../stores/app.ts'
import { openFile } from '../../stores/files.ts'
import { TaskCard, TaskOutcome } from './TaskCard.tsx'

export const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => toast('Kopyalandı'), () => toast('Panoya yazılamadı', 'error'))

export function Markdown({ text, runnable = false }: { text: string; runnable?: boolean }) {
  const html = useMemo(() => renderMarkdown(text, runnable), [text, runnable])
  const click = (e: MouseEvent) => {
    const target = e.target as Element
    const link = target.closest('a')
    if (link) { e.preventDefault(); void attempt(() => call('app.external', { url: link.href })) }
    const button = target.closest<HTMLButtonElement>('[data-copy], [data-run]')
    if (!button) return
    const code = button.closest('.code')!.querySelector('code')!.textContent!
    const { run } = button.dataset
    if (run === undefined) return copy(code)
    if (!isShellLanguage(run)) return
    // Çift tıklama komutu iki kez çalıştırmasın.
    button.disabled = true
    void runInTerminal(run, code).finally(() => setTimeout(() => { button.disabled = false }, 600))
  }
  return <div className="md" onClick={click} dangerouslySetInnerHTML={{ __html: html }} />
}

export const MessageView = memo(function MessageView({ message, task }: { message: Message; task?: Task }) {
  return message.role === 'user' ? <UserMessage message={message} task={task} /> : <Reply message={message} task={task} />
})

function useActions(message: Message, task?: Task) {
  const active = !!task && activeStatuses.includes(task.status)
  const remove = async () => {
    if (await confirm({ title: 'Mesaj silinsin mi?', text: 'Yalnız bu mesaj silinir. Dosya değişiklikleri kalır.', action: 'Sil', danger: true })) await attempt(() => call('messages.remove', { id: message.id }))
  }
  return { active, common: <>
    <IconButton icon="copy" size={14} label="Kopyala" onClick={() => copy(message.content)} />
    <IconButton icon="branch" size={14} label="Buradan yeni sohbet" onClick={() => forkMessage(message.id)} />
    <IconButton icon="trash" size={14} label="Sil" disabled={active} onClick={remove} />
  </> }
}

function UserMessage({ message, task }: { message: Message; task?: Task }) {
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const { common } = useActions(message)
  const running = !!task && busyStatuses.includes(task.status)
  const submit = async () => {
    if (!editing?.trim() || busy) return
    setBusy(true)
    const sent = await attempt(() => call('tasks.edit', { messageId: message.id, content: editing }))
    setBusy(false)
    if (sent) setEditing(null)
  }
  if (editing !== null) return <article className="message user editing">
    <Textarea autoFocus rows={Math.min(12, editing.split('\n').length + 1)} aria-label="Mesajı düzenle" value={editing} onChange={e => setEditing(e.target.value)}
      onKeyDown={e => { if (e.key === 'Escape') setEditing(null); if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit() } }} />
    <footer><small className="grow">Sonraki mesajlar arşivde bir kopyada saklanır.</small><Button small look="ghost" onClick={() => setEditing(null)}>Vazgeç</Button><Button small look="primary" busy={busy} disabled={!editing.trim()} onClick={submit}>Yeniden gönder</Button></footer>
  </article>
  return <article className="message user">
    <div className="bubble">
      {message.attachments.length > 0 && <div className="attachments">{message.attachments.map(a => a.kind === 'image' ? <img key={a.id} src={`/ek/${a.id}/${encodeURIComponent(a.name)}`} alt={a.name} /> : <span key={a.id} className="chip"><Icon name="clip" size={13} />{a.name}</span>)}</div>}
      {message.content && <p>{message.content}</p>}
      {message.files.length > 0 && <div className="chips">{message.files.map(f => <button key={f} type="button" className="chip" title={f} onClick={() => openFile(f)}><FileIcon name={f} />{baseName(f)}</button>)}</div>}
    </div>
    <div className="actions"><small>{time(message.createdAt)}{message.editedAt && ' · düzenlendi'}</small><IconButton icon="edit" size={14} label="Düzenle ve yeniden gönder" disabled={running} onClick={() => setEditing(message.content)} />{common}</div>
  </article>
}

function Reply({ message, task }: { message: Message; task?: Task }) {
  const { active, common } = useActions(message, task)
  const live = !!task && message.status === 'streaming'
  // Tek uzmanda sağlayıcı adımdan bilinir; ekipte adımlar kendi satırında gösterilir.
  const provider = message.provider ?? (task?.steps.length === 1 ? task.steps[0]!.provider : null)
  return <article className="message reply">
    <header>{provider ? <ProviderMark id={provider} /> : <Icon name="users" size={13} />}<b>{message.agentName ?? 'Asistan'}</b>{provider && <small>{providerNames[provider]}</small>}<small>{time(message.createdAt)}</small></header>
    {task && <TaskCard task={task} live={live} />}
    {!live && message.content && <Markdown text={message.content} runnable />}
    {!live && message.status === 'cancelled' && <p className="faint">İptal edildi</p>}
    {task && <TaskOutcome task={task} />}
    {!live && <div className="actions">{task && <IconButton icon="refresh" size={14} label="Yeniden yanıtla" disabled={active} onClick={() => attempt(() => call('tasks.regenerate', { messageId: message.id }))} />}{common}</div>}
  </article>
}
