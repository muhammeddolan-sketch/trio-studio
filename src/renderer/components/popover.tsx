import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { createStore } from '../stores/store.ts'
import { Icon, type IconName } from './icons.tsx'

export type MenuItem = 'sep' | { heading: string } | { label: string; hint?: string; icon?: IconName; mark?: ReactNode; checked?: boolean; danger?: boolean; disabled?: boolean; run: () => void }
type Anchor = Element | { x: number; y: number }
interface Open { key: number; anchor: Anchor; content: ReactNode; width?: number; label: string }

const store = createStore<{ open: Open | null }>({ open: null })
let key = 0
/** Açık menünün düğmesine basılınca menü tıklamadan önce kapanır; aynı tıklama onu yeniden açmasın. */
let pressed: Anchor | null = null
addEventListener('pointerdown', e => { const anchor = store.get().open?.anchor; pressed = anchor instanceof Element && anchor.contains(e.target as Node) ? anchor : null }, true)

export function openPopover(anchor: Anchor, content: ReactNode, options: { width?: number; label?: string } = {}) {
  if (pressed === anchor) { pressed = null; return }
  store.set({ open: { key: ++key, anchor, content, width: options.width, label: options.label ?? 'Menü' } })
}
export const closePopover = () => store.set({ open: null })
export const openMenu = (anchor: Anchor, items: MenuItem[], options?: { width?: number; label?: string }) => openPopover(anchor, <Menu items={items} />, options)

function Menu({ items }: { items: MenuItem[] }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { (ref.current?.querySelector<HTMLElement>('[aria-checked=true]') ?? ref.current?.querySelector<HTMLElement>('button:enabled'))?.focus() }, [])
  const move = (event: KeyboardEvent) => {
    const buttons = [...ref.current!.querySelectorAll<HTMLButtonElement>('button:enabled')]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next = event.key === 'ArrowDown' ? (at + 1) % buttons.length : event.key === 'ArrowUp' ? (at - 1 + buttons.length) % buttons.length
      : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
        : event.key.length === 1 && event.key !== ' ' ? buttons.findIndex((b, i) => i > at && b.textContent!.toLocaleLowerCase('tr').startsWith(event.key.toLocaleLowerCase('tr'))) : -1
    if (event.key === 'Tab') closePopover()
    if (next < 0) return
    event.preventDefault()
    buttons[next]?.focus()
  }
  return <div ref={ref} role="menu" className="menu" onKeyDown={move}>{items.map((item, i) => {
    if (item === 'sep') return <hr key={i} />
    if ('heading' in item) return <div key={i} className="menu-heading">{item.heading}</div>
    return <button key={i} type="button" role={item.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.checked} disabled={item.disabled} className={item.danger ? 'danger' : undefined}
      onClick={() => { closePopover(); item.run() }}>
      {item.mark ?? (item.icon && <Icon name={item.icon} />)}<span className="grow">{item.label}{item.hint && <small>{item.hint}</small>}</span>{item.checked && <Icon name="check" size={14} />}
    </button>
  })}</div>
}

export function PopoverHost() {
  const open = store.use(s => s.open)
  if (!open) return null
  const host = open.anchor instanceof Element ? open.anchor.closest('dialog') : document.querySelector('dialog[open]:last-of-type')
  return createPortal(<Popover key={open.key} open={open} />, host ?? document.body)
}

function Popover({ open }: { open: Open }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    el.showPopover()
    const place = () => {
      const { anchor } = open
      const box = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y, width: 0 }
      const gap = anchor instanceof Element ? 6 : 0
      if (anchor instanceof Element) el.style.minWidth = `${Math.min(box.width, innerWidth - 16)}px`
      const { offsetWidth: w, offsetHeight: h } = el
      const left = box.left + w > innerWidth - 8 ? box.right - w : box.left
      const below = box.bottom + gap
      const top = below + h > innerHeight - 8 && box.top - gap - h >= 8 ? box.top - gap - h : below
      el.style.left = `${Math.max(8, Math.min(left, innerWidth - w - 8))}px`
      el.style.top = `${Math.max(8, Math.min(top, innerHeight - h - 8))}px`
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(el)
    addEventListener('resize', closePopover)
    return () => { observer.disconnect(); removeEventListener('resize', closePopover) }
  }, [open])
  return <div ref={ref} popover="auto" className="popover" style={{ width: open.width }} role={open.width ? 'dialog' : undefined} aria-label={open.label}
    onToggle={e => { if (e.newState === 'closed' && store.get().open === open) closePopover() }}>{open.content}</div>
}

/** İpucu: data-tip taşıyan her öğe için tek katman. */
export function TooltipHost() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current!
    let timer = 0
    let target: Element | null = null
    const hide = () => { clearTimeout(timer); target = null; if (el.matches(':popover-open')) el.hidePopover() }
    const show = (event: Event) => {
      const next = (event.target as Element).closest?.('[data-tip]') ?? null
      if (next === target) return
      hide()
      if (!next || (event.type === 'focusin' && !next.matches(':focus-visible'))) return
      target = next
      timer = window.setTimeout(() => {
        if (!next.isConnected) return
        el.textContent = next.getAttribute('data-tip')
        el.showPopover()
        const box = next.getBoundingClientRect()
        const { offsetWidth: w, offsetHeight: h } = el
        el.style.left = `${Math.max(6, Math.min(box.left + box.width / 2 - w / 2, innerWidth - w - 6))}px`
        el.style.top = `${box.bottom + 6 + h > innerHeight ? Math.max(4, box.top - h - 6) : box.bottom + 6}px`
      }, 450)
    }
    const events = ['pointerdown', 'keydown', 'wheel', 'blur'] as const
    addEventListener('pointerover', show)
    addEventListener('focusin', show)
    for (const e of events) addEventListener(e, hide, true)
    return () => { hide(); removeEventListener('pointerover', show); removeEventListener('focusin', show); for (const e of events) removeEventListener(e, hide, true) }
  }, [])
  return <div ref={ref} popover="manual" role="tooltip" className="tooltip" />
}
