import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Message, Task } from '../../../shared/types/domain.ts'
import { Icon } from '../../components/icons.tsx'
import { Button, IconButton, Loading } from '../../components/ui.tsx'
import type { Mode } from '../../layouts/Shell.tsx'
import { app, attachDropped, currentProject, editDraft, loadOlder } from '../../stores/app.ts'
import { Composer } from './Composer.tsx'
import { MessageView } from './MessageView.tsx'

export function Chat({ mode }: { mode: Mode }) {
  const messages = app.use(s => s.messages)
  const tasks = app.use(s => s.tasks)
  const more = app.use(s => s.more)
  const loading = app.use(s => s.loading)
  const conversationId = app.use(s => s.conversationId)
  const scroller = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const [away, setAway] = useState(false)
  const [over, setOver] = useState(false)
  const byId = useMemo(() => new Map(tasks.map(t => [t.id, t])), [tasks])

  const toEnd = (smooth = false) => { const el = scroller.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth && document.documentElement.dataset.motion !== 'off' ? 'smooth' : 'instant' }) }
  useLayoutEffect(() => { stick.current = true; setAway(false); toEnd() }, [conversationId])
  // İçerik büyüdükçe yalnız kullanıcı zaten alttaysa izlenir.
  useEffect(() => {
    if (!inner.current) return
    const observer = new ResizeObserver(() => { if (stick.current) toEnd() })
    observer.observe(inner.current)
    observer.observe(scroller.current!)
    return () => observer.disconnect()
  }, [])
  const last = messages.at(-1)
  useEffect(() => { if (last?.role === 'user' || (last?.status === 'streaming' && messages.at(-2)?.role === 'user' && Date.now() - last.createdAt < 2000)) { stick.current = true; toEnd() } }, [last?.id])

  const older = async () => {
    const el = scroller.current!
    const from = el.scrollHeight - el.scrollTop
    stick.current = false
    await loadOlder()
    requestAnimationFrame(() => { el.scrollTop = el.scrollHeight - from })
  }

  return <div className="chat" data-over={over || undefined}
    onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
    onDrop={e => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) void attachDropped([...e.dataTransfer.files]) }}>
    <div ref={scroller} className="scroll chat-scroll" tabIndex={-1} onScroll={e => {
      const el = e.currentTarget
      const near = el.scrollHeight - el.scrollTop - el.clientHeight < 60
      stick.current = near
      setAway(!near)
    }}>
      <div ref={inner} className="chat-inner">
        {more && <Button look="ghost" small className="older" busy={loading} onClick={older}>Önceki mesajlar</Button>}
        {loading && !messages.length ? <Loading /> : !messages.length ? <Start /> : messages.map(m => <Item key={m.id} message={m} task={m.taskId ? byId.get(m.taskId) : undefined} />)}
      </div>
    </div>
    {away && messages.length > 0 && <IconButton icon="arrowDown" label="En alta in" className="to-end" onClick={() => { stick.current = true; toEnd(true) }} />}
    <Composer key={conversationId} mode={mode} />
    {over && <div className="drop-hint"><Icon name="clip" size={22} />Eklemek için bırak</div>}
  </div>
}

const Item = ({ message, task }: { message: Message; task?: Task }) => <MessageView message={message} task={task} />

const ideas: [string, string][] = [
  ['Projeyi anlat', 'Bu projeyi kısaca anlat: ne yapıyor, nasıl çalışıyor, nereden başlamalıyım?'],
  ['Hata bul', '/review Projedeki en ciddi hataları bul.'],
  ['Sıradaki işi planla', '/plan ']
]
function Start() {
  const project = app.use(currentProject)
  return <div className="start"><h1>{project?.name}</h1><p>Bir istek yaz. İlgili dosyaları ve uygun uzmanı Trio seçer, göndermeden önce değiştirebilirsin.</p>
    <div>{ideas.map(([label, text]) => <Button key={label} onClick={() => { editDraft({ text }); document.getElementById('istek')?.focus() }}>{label}</Button>)}</div></div>
}
