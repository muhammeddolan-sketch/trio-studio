import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ComponentProps, type KeyboardEvent, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { createStore } from '../stores/store.ts'
import { Icon, type IconName } from './icons.tsx'
import { openMenu } from './popover.tsx'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { icon?: IconName; look?: 'plain' | 'primary' | 'ghost' | 'danger'; busy?: boolean; small?: boolean }
export function Button({ icon, look = 'plain', busy, small, children, className = '', disabled, ...rest }: ButtonProps) {
  return <button type="button" className={`btn ${look}${small ? ' small' : ''} ${className}`} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
    {busy ? <span className="spinner" /> : icon && <Icon name={icon} />}{children && <span>{children}</span>}
  </button>
}
export function IconButton({ icon, label, active, size, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string; active?: boolean; size?: number }) {
  return <button type="button" className={`icon-btn ${className}`} aria-label={label} data-tip={label} aria-pressed={active} {...rest}><Icon name={icon} size={size} /></button>
}
export const Input = ({ className = '', ...rest }: ComponentProps<'input'>) => <input className={`field ${className}`} spellCheck={false} {...rest} />
export const Textarea = ({ className = '', ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={`field ${className}`} {...rest} />

export function SearchInput({ value, onChange, placeholder, id }: { value: string; onChange: (value: string) => void; placeholder: string; id?: string }) {
  return <div className="search"><Icon name="search" size={14} />
    <input id={id} type="text" value={value} placeholder={placeholder} aria-label={placeholder} spellCheck={false} onChange={e => onChange(e.target.value)}
      onKeyDown={e => { if (e.key === 'Escape' && value) { e.stopPropagation(); onChange('') } }} />
    {value && <IconButton icon="close" label="Aramayı temizle" size={12} onClick={() => onChange('')} />}
  </div>
}

export interface Option<T> { value: T; label: string; hint?: string; mark?: ReactNode; heading?: string }
export function Select<T extends string | number | null>({ value, options, onChange, label, className = '', disabled }: { value: T; options: Option<T>[]; onChange: (value: T) => void; label: string; className?: string; disabled?: boolean }) {
  const current = options.find(o => o.value === value)
  const open = (el: Element) => openMenu(el, options.flatMap(o => [...(o.heading ? [{ heading: o.heading }] : []), { label: o.label, hint: o.hint, mark: o.mark, checked: o.value === value, run: () => onChange(o.value) }]), { label })
  return <button type="button" className={`select ${className}`} aria-haspopup="menu" aria-label={`${label}: ${current?.label ?? 'seçilmedi'}`} disabled={disabled}
    onClick={e => open(e.currentTarget)} onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); open(e.currentTarget) } }}>
    {current?.mark}<span className="grow">{current?.label ?? 'Seç'}</span><Icon name="down" size={13} />
  </button>
}

export function NumberField({ label, value, min, max, unit, onSave }: { label: string; value: number; min: number; max: number; unit?: string; onSave: (value: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const commit = () => {
    const next = Math.round(Number(text))
    if (!text.trim() || !Number.isFinite(next)) { setText(String(value)); return }
    const fit = Math.max(min, Math.min(max, next))
    if (fit !== next) toast(`${label}: ${min} ile ${max} arasında olmalı`)
    setText(String(fit))
    if (fit !== value) onSave(fit)
  }
  return <span className="number"><Input inputMode="numeric" aria-label={label} value={text} onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit() }} />{unit && <small>{unit}</small>}</span>
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" className="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}><span /></button>
}
export function Check({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return <button type="button" role="checkbox" className="check" aria-checked={checked} aria-label={label} onClick={e => { e.stopPropagation(); onChange(!checked) }}>{checked && <Icon name="check" size={11} />}</button>
}

export function Tabs<T extends string>({ value, tabs, onChange, label }: { value: T; tabs: { id: T; label: string; badge?: number }[]; onChange: (value: T) => void; label: string }) {
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = (tabs.findIndex(t => t.id === value) + step + tabs.length) % tabs.length
    onChange(tabs[next]!.id);
    (e.currentTarget.children[next] as HTMLElement).focus()
  }
  return <div className="tabs" role="tablist" aria-label={label} onKeyDown={keys}>{tabs.map(t =>
    <button key={t.id} type="button" role="tab" aria-selected={t.id === value} tabIndex={t.id === value ? 0 : -1} onClick={() => onChange(t.id)}><span>{t.label}</span>{!!t.badge && <i className="badge">{t.badge}</i>}</button>)}</div>
}

export function Empty({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return <div className="empty"><Icon name={icon} size={22} /><b>{title}</b>{children}</div>
}
export const Loading = ({ label = 'Yükleniyor' }: { label?: string }) => <div className="loading" role="status"><span className="spinner" />{label}</div>

export function Dialog({ title, onClose, children, footer, size = 'medium', busy }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'small' | 'medium' | 'large'; busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const down = useRef<EventTarget | null>(null)
  useEffect(() => {
    const el = ref.current!
    if (!el.open) el.showModal()
    el.querySelector<HTMLElement>('[autofocus],[data-autofocus]')?.focus()
  }, [])
  return <dialog ref={ref} className={`dialog ${size}`} aria-labelledby={id} onCancel={e => { if (e.target !== ref.current) return; e.preventDefault(); if (!busy) onClose() }}
    onPointerDown={e => { down.current = e.target }} onClick={e => { if (e.target === ref.current && down.current === ref.current && !busy) onClose() }}>
    <div className="dialog-box">
      <header><h2 id={id}>{title}</h2><IconButton icon="close" label="Kapat" disabled={busy} onClick={onClose} /></header>
      <div className="dialog-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </div>
  </dialog>
}

// ── Bildirim ve onay ──────────────────────────────────────────
interface Toast { id: number; kind: 'info' | 'success' | 'error'; text: string }
interface Question { title: string; text?: string; action: string; other?: string; cancel?: string; danger?: boolean; input?: { label: string; value: string }; settle: (value: string | null) => void }
const feedback = createStore<{ toasts: Toast[]; question: Question | null }>({ toasts: [], question: null })
let toastId = 0

const dismiss = (id: number) => feedback.set(s => ({ toasts: s.toasts.filter(t => t.id !== id) }))
export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = ++toastId
  feedback.set(s => ({ toasts: [...s.toasts.filter(t => t.text !== text).slice(-2), { id, kind, text }] }))
  setTimeout(() => dismiss(id), kind === 'error' ? 8000 : 3500)
}
const ask = (question: Omit<Question, 'settle'>) => new Promise<string | null>(resolve => {
  feedback.get().question?.settle(null)
  feedback.set({ question: { ...question, settle: value => { feedback.set({ question: null }); resolve(value) } } })
})
export const confirm = async (question: { title: string; text?: string; action: string; cancel?: string; danger?: boolean }) => (await ask(question)) !== null
export const prompt = async (question: { title: string; text?: string; action: string; label: string; value?: string }) => {
  const value = await ask({ ...question, input: { label: question.label, value: question.value ?? '' } })
  return value?.trim() || null
}
/** Üç yollu soru: vazgeçilirse null. */
export const choose = async (question: { title: string; text: string; action: string; other: string }) => {
  const value = await ask(question)
  return value === null ? null : value === 'other' ? 'other' : 'action'
}
/** Hata kullanıcıya gösterilir; başarısızlıkta undefined döner. */
export async function attempt<T>(run: () => Promise<T>, done?: string): Promise<T | undefined> {
  try {
    const value = await run()
    if (done) toast(done, 'success')
    return value
  } catch (error) { toast((error as Error).message, 'error') }
}

export function FeedbackHost() {
  const { toasts, question } = feedback.use(s => s)
  const ref = useRef<HTMLDivElement>(null)
  // Açık bir pencerenin altında kalmaması için her değişiklikte en üst katmana alınır.
  useEffect(() => { const el = ref.current!; if (el.matches(':popover-open')) el.hidePopover(); if (toasts.length) el.showPopover() }, [toasts])
  return <>
    {question && <Ask key={question.title} question={question} />}
    <div ref={ref} popover="manual" className="toasts" role="status" aria-live="polite">{toasts.map(t =>
      <button key={t.id} type="button" className={`toast ${t.kind}`} onClick={() => dismiss(t.id)}><Icon name={t.kind === 'error' ? 'alert' : t.kind === 'success' ? 'check' : 'info'} /><span>{t.text}</span></button>)}</div>
  </>
}
function Ask({ question }: { question: Question }) {
  const [value, setValue] = useState(question.input?.value ?? '')
  const ok = () => question.settle(value)
  const ready = !question.input || !!value.trim()
  return <Dialog title={question.title} size="small" onClose={() => question.settle(null)} footer={<>
    <Button look="ghost" onClick={() => question.settle(null)}>{question.cancel ?? 'Vazgeç'}</Button>
    {question.other && <Button onClick={() => question.settle('other')}>{question.other}</Button>}
    <Button look={question.danger ? 'danger' : 'primary'} disabled={!ready} data-autofocus={question.input ? undefined : ''} onClick={ok}>{question.action}</Button>
  </>}>
    {question.text && <p>{question.text}</p>}
    {question.input && <label className="stack"><span>{question.input.label}</span><Input data-autofocus="" value={value} onFocus={e => e.target.select()} onChange={e => setValue(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && ready) ok() }} /></label>}
  </Dialog>
}

/** Sabit satır yükseklikli uzun liste: yalnız görünen satırlar çizilir. */
export function VirtualList<T>({ items, row, render, className = '', label, role }: { items: T[]; row: number; render: (item: T, index: number) => ReactNode; className?: string; label: string; role?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ top: 0, height: 600 })
  useEffect(() => {
    const el = ref.current!
    const observer = new ResizeObserver(() => setView({ top: el.scrollTop, height: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const from = Math.max(0, Math.min(Math.floor(view.top / row), items.length) - 8)
  const to = Math.min(items.length, Math.ceil((view.top + view.height) / row) + 8)
  return <div ref={ref} className={`scroll ${className}`} aria-label={label} role={role} onScroll={e => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}>
    <div style={{ height: items.length * row, position: 'relative' }}><div style={{ transform: `translateY(${from * row}px)` }}>{items.slice(from, to).map((item, i) => render(item, from + i))}</div></div>
  </div>
}
