import { FitAddon } from '@xterm/addon-fit'
import { Terminal as Xterm } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useRef, useState } from 'react'
import type { Output } from '../../lib/api.ts'
import { attempt, Button, Empty, IconButton } from '../../components/ui.tsx'
import { call, onEvent } from '../../lib/api.ts'
import { comboFor, comboOf, shortcutIds } from '../../lib/shortcuts.ts'
import { app, quote } from '../../stores/app.ts'

type Info = Output<'terminal.list'>[number]

export default function Terminal() {
  const projectId = app.use(s => s.projectId)!
  const [items, setItems] = useState<Info[]>([])
  const [current, setCurrent] = useState<string | null>(null)
  const wanted = app.use(s => s.terminal)
  const refresh = async (select?: string) => {
    const list = await call('terminal.list', { projectId })
    setItems(list)
    setCurrent(c => [select, c].find(id => list.some(t => t.id === id)) ?? list[0]?.id ?? null)
  }
  // Sohbetten çalıştırılan komutun terminali öne gelir; panel o anda ilk kez açılıyor olabilir.
  useEffect(() => { void refresh(wanted?.id); return onEvent(e => { if (e.type === 'terminal.exit') void refresh() }) }, [projectId, wanted])
  const create = () => attempt(async () => refresh((await call('terminal.create', { projectId, cols: 100, rows: 20 })).id))
  const close = (id: string) => attempt(async () => { await call('terminal.close', { id }); await refresh() })
  if (!items.length) return <Empty icon="terminal" title="Açık terminal yok"><Button small icon="plus" onClick={create}>Terminal aç</Button></Empty>
  return <div className="terminal">
    <div className="terminal-tabs">{items.map(t => <span key={t.id} data-current={t.id === current || undefined}><button type="button" aria-pressed={t.id === current} onClick={() => setCurrent(t.id)}>{t.title}{t.exited !== null && ' (bitti)'}</button><IconButton icon="close" size={11} label={`${t.title}: kapat`} onClick={() => close(t.id)} /></span>)}<IconButton icon="plus" size={14} label="Yeni terminal" onClick={create} /></div>
    {current && <Screen key={current} id={current} />}
  </div>
}

function Screen({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const fontSize = app.use(s => s.settings['terminal.fontSize'])
  const [selection, setSelection] = useState('')
  useEffect(() => {
    const css = getComputedStyle(document.documentElement)
    const color = (name: string) => css.getPropertyValue(name).trim()
    const term = new Xterm({ fontFamily: "'Cascadia Mono', Consolas, monospace", fontSize, cursorBlink: document.documentElement.dataset.motion !== 'off', scrollback: 5000, theme: { background: color('--bg'), foreground: color('--ink'), cursor: color('--lime'), selectionBackground: '#cff78c40' } })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(ref.current!)
    // Geçmiş gelene kadar düşen veri sıraya alınır; ikisi birleşince satır kaybolmaz.
    let waiting: string[] | null = []
    const off = onEvent(e => { if (e.type === 'terminal.data' && e.id === id) waiting ? waiting.push(e.data) : term.write(e.data) })
    void call('terminal.history', { id }).then(text => { term.write(text); for (const data of waiting ?? []) term.write(data); waiting = null })
    term.onData(data => void call('terminal.write', { id, data }).catch(() => {}))
    term.onSelectionChange(() => setSelection(term.getSelection()))
    term.attachCustomKeyEventHandler(e => {
      if (e.type === 'keydown' && e.ctrlKey && e.key.toLowerCase() === 'c' && term.hasSelection()) { void navigator.clipboard.writeText(term.getSelection()); return false }
      // Uygulama kısayolları terminal odaktayken de çalışır; geri kalan tuşlar kabuğa gider.
      const combo = comboOf(e)
      return !combo || !shortcutIds.some(x => comboFor(x, app.get().settings.shortcuts) === combo)
    })
    const resize = () => { if (!ref.current?.offsetHeight) return; fit.fit(); void call('terminal.resize', { id, cols: Math.max(2, term.cols), rows: Math.max(1, term.rows) }).catch(() => {}) }
    const observer = new ResizeObserver(resize)
    observer.observe(ref.current!)
    term.focus()
    return () => { observer.disconnect(); off(); term.dispose() }
  }, [id, fontSize])
  return <><div ref={ref} className="terminal-screen" />{selection.trim() && <Button small className="terminal-ask" onClick={() => quote('Terminal çıktısı', selection.slice(0, 8000))}>Seçimi asistana gönder</Button>}</>
}
