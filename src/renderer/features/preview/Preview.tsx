import type { WebviewTag } from 'electron'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { isPreviewUrl } from '../../../shared/text.ts'
import { Icon } from '../../components/icons.tsx'
import { closePopover, openMenu } from '../../components/popover.tsx'
import { attempt, Button, Empty, IconButton, Input, Loading, NumberField, Select, toast } from '../../components/ui.tsx'
import { call, onEvent, type Output } from '../../lib/api.ts'
import { addAttachments, app, openTerminal, quote } from '../../stores/app.ts'
import { showChat } from '../../stores/files.ts'
import { preview, visit, type Size } from '../../stores/preview.ts'

interface Problem { level: 'error' | 'warning'; text: string; where: string; count: number }
interface PageState { error: string; busy: boolean; back: boolean; outside: string; problems: Problem[] }

const sizes: Record<Size, { label: string; width?: number; height?: number }> = {
  fit: { label: 'Pencereye göre' }, desktop: { label: 'Masaüstü', width: 1440 }, tablet: { label: 'Tablet', width: 820, height: 1180 }, mobile: { label: 'Mobil', width: 390, height: 844 }, custom: { label: 'Özel boyut' }
}
function short(url: string) {
  const text = url.replace(/^(https?|proje):\/\/(p\w+\/)?/, '').replace(/^([^/]+)\/$/, '$1')
  // UTF-8 olmayan kaçış dizisi (%FE) çözülemez; adres olduğu gibi görünür.
  try { return decodeURI(text) } catch { return text }
}
/** "5173", "localhost:5173/hakkinda", "hakkinda.html" veya tam adres. */
function address(text: string, current: string) {
  const value = text.trim()
  if (/^[^:?#]+\.html?([?#].*)?$/i.test(value) && !/^(localhost|127\.)/.test(value) && current.startsWith('proje://')) return new URL(`/${value}`, current).href
  const full = /^:?\d+(\/|$)/.test(value) ? `http://localhost:${value.replace(/^:/, '')}` : /^\w+:\/\//.test(value) ? value : `http://${value}`
  return value && isPreviewUrl(full) ? full : null
}

/** Yerel site. Sekme açık kaldıkça sayfa da açık kalır; öne geçip arkaya gitmek onu yeniden yüklemez. */
export function Preview() {
  const { url, turn, size, width, height } = preview.use(s => s)
  const projectId = app.use(s => s.projectId)!
  const view = useRef<HTMLElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [box, setBox] = useState({ width: 0, height: 0 })
  const [text, setText] = useState(short(url))
  const [servers, setServers] = useState<Output<'preview.servers'> | null>(null)
  const [log, setLog] = useState(false)
  const [page, setPage] = useState<PageState>({ error: '', busy: false, back: false, outside: '', problems: [] })
  const update = (patch: Partial<PageState>) => setPage(p => ({ ...p, ...patch }))
  /** Sayfa hazır olmadan çağrılan yöntem hata atar; o anda yapılacak iş de yoktur. */
  const act = <T,>(run: (view: WebviewTag) => T) => { try { return run(view.current as WebviewTag) } catch { return undefined } }

  const search = async () => {
    setServers(null)
    const found = await attempt(() => call('preview.servers', { projectId })) ?? []
    setServers(found)
    // Ararken proje değiştiyse bu ekran kapanmıştır; bulunan site yeni projeye taşınmaz.
    if (stage.current && found.length === 1 && !preview.get().url) visit(found[0]!.url)
  }
  useEffect(() => { if (!url) void search() }, [])
  useEffect(() => { if (document.activeElement !== input.current) setText(short(url)) }, [url])
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setBox({ width: entry!.contentRect.width, height: entry!.contentRect.height }))
    observer.observe(stage.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => onEvent(e => {
    if (e.type === 'preview.outside') update({ outside: e.url })
    if (e.type === 'preview.press') closePopover()
    if (e.type === 'files' && e.projectId === projectId && preview.get().url.startsWith('proje:')) act(v => v.reload())
  }), [projectId])

  useLayoutEffect(() => {
    const el = view.current as WebviewTag | null
    if (!el) return
    const back = () => update({ back: act(v => v.canGoBack()) ?? false })
    el.addEventListener('did-navigate', e => { preview.set({ url: e.url }); update({ error: '', problems: [] }) })
    el.addEventListener('did-navigate-in-page', e => { if (e.isMainFrame) { preview.set({ url: e.url }); back() } })
    el.addEventListener('dom-ready', back)
    el.addEventListener('did-start-loading', () => update({ busy: true, outside: '' }))
    el.addEventListener('did-stop-loading', () => update({ busy: false }))
    el.addEventListener('did-fail-load', e => {
      // -3: yeni gezinme eskisini iptal etti.
      if (!e.isMainFrame || e.errorCode === -3) return
      preview.set({ url: e.validatedURL })
      update({ error: e.errorCode === -102 ? 'Sunucu yanıt vermiyor. Çalışıyor mu?' : e.errorDescription || `Hata ${e.errorCode}`, problems: [] })
    })
    el.addEventListener('render-process-gone', () => update({ error: 'Sayfa beklenmedik biçimde kapandı.', busy: false }))
    el.addEventListener('console-message', e => {
      if (e.level < 2 || e.message.startsWith('Electron Security Warning')) return
      const where = e.sourceId && `${short(e.sourceId).replace(/^[^/]+(?=\/)/, '').split('?')[0]}${e.line > 1 ? `:${e.line}` : ''}`
      const next: Problem = { level: e.level > 2 ? 'error' : 'warning', text: e.message.slice(0, 2000), where, count: 1 }
      setPage(p => {
        const at = p.problems.findIndex(x => x.text === next.text && x.where === where)
        return { ...p, problems: at < 0 ? [...p.problems, next].slice(-200) : p.problems.with(at, { ...next, count: p.problems[at]!.count + 1 }) }
      })
    })
  }, [!!url])
  useLayoutEffect(() => { if (url) view.current!.setAttribute('src', url) }, [turn, !!url])

  const go = (e: FormEvent) => {
    e.preventDefault()
    const next = address(text, url)
    if (!next) return toast('Önizleme yalnız bu bilgisayardaki adresleri açar. Örneğin: localhost:3000', 'error')
    visit(next)
    input.current!.blur()
  }
  const pick = async (anchor: Element) => {
    const found = await attempt(() => call('preview.servers', { projectId }))
    if (found) openMenu(anchor, found.length ? found.map(s => ({ label: s.title || short(s.url), hint: s.url.startsWith('proje:') ? 'Sunucu gerekmez' : short(s.url), run: () => visit(s.url) })) : [{ label: 'Çalışan yerel site bulunamadı', disabled: true, run: () => {} }], { label: 'Yerel siteler' })
  }
  const shoot = () => attempt(async () => { addAttachments([await call('preview.capture')]); showChat() })
  const { problems, error, busy, outside } = page
  const errors = problems.filter(p => p.level === 'error').reduce((n, p) => n + p.count, 0)

  const fixed = size === 'custom' ? { width, height } : sizes[size]
  const w = fixed.width ?? box.width
  const scale = Math.min(1, box.width / w, fixed.height ? box.height / fixed.height : 1) || 1
  const h = fixed.height ?? box.height / scale
  const place = { width: w, height: h, transform: `translate(${Math.round((box.width - w * scale) / 2)}px, ${Math.round((box.height - h * scale) / 2)}px) scale(${scale})` }

  return <section className="preview" aria-label="Önizleme">
    <header className="pane-bar">
      <IconButton icon="back" label="Geri" disabled={!page.back} onClick={() => act(v => v.goBack())} />
      {busy ? <span className="icon-btn"><span className="spinner" /></span> : <IconButton icon="refresh" label="Yenile" disabled={!url} onClick={() => (error ? visit(url) : act(v => v.reload()))} />}
      <form className="address" onSubmit={go}>
        <Input ref={input} aria-label="Adres" placeholder="localhost:3000" value={text} onChange={e => setText(e.target.value)} onFocus={e => e.target.select()} onBlur={() => setText(short(preview.get().url))} />
        <IconButton icon="down" size={13} label="Yerel siteler" onClick={e => void pick(e.currentTarget)} />
      </form>
      <Select label="Ekran boyutu" value={size} onChange={size => preview.set({ size })} options={(Object.keys(sizes) as Size[]).map(value => ({ value, label: sizes[value].label, hint: sizes[value].height ? `${sizes[value].width} × ${sizes[value].height}` : sizes[value].width ? `${sizes[value].width} genişlik` : undefined }))} />
      {size === 'custom' && <><NumberField label="Genişlik" value={width} min={200} max={3840} onSave={width => preview.set({ width })} /><NumberField label="Yükseklik" value={height} min={200} max={3840} onSave={height => preview.set({ height })} /></>}
      {scale < 1 && <small className="wide-only">%{Math.round(scale * 100)}</small>}
      {problems.length > 0 && <button type="button" className={`pill${errors ? ' low' : ''}`} aria-pressed={log} aria-label={`Konsol: ${errors} hata`} data-tip="Konsol" onClick={() => setLog(!log)}><Icon name="alert" size={14} /><b>{errors || problems.length}</b></button>}
      <IconButton icon="camera" label="Ekran görüntüsünü göreve ekle" disabled={!url || !!error} onClick={shoot} />
      <IconButton icon="more" label="Önizleme işlemleri" disabled={!url} onClick={e => openMenu(e.currentTarget, [
        ...(url.startsWith('http') ? [{ label: 'Tarayıcıda aç', icon: 'open' as const, run: () => void attempt(() => call('app.external', { url })) }] : []),
        { label: 'Geliştirici araçları', icon: 'tool', run: () => { act(v => v.openDevTools()) } }])} />
    </header>
    {outside && <div className="notice calm" role="status"><span>Dış adres önizlemede açılmaz: {short(outside).split('/')[0]}</span><Button small look="ghost" onClick={() => update({ outside: '' })}>Kapat</Button><Button small onClick={() => { update({ outside: '' }); void attempt(() => call('app.external', { url: outside })) }}>Tarayıcıda aç</Button></div>}
    <div ref={stage} className="stage">
      {url ? <webview ref={view as never} style={place} />
        : !servers ? <Loading label="Yerel site aranıyor" />
          : !servers.length ? <Empty icon="eye" title="Çalışan yerel site bulunamadı"><p>Sunucuyu terminalden başlat ya da adresini yukarıya yaz.</p><div className="inline"><Button onClick={search}>Yeniden ara</Button><Button look="ghost" onClick={openTerminal}>Terminali aç</Button></div></Empty>
            : <Empty icon="eye" title="Hangisi açılsın?">{servers.map(s => <button key={s.url} type="button" className="row server" onClick={() => visit(s.url)}><span className="grow">{s.title || short(s.url)}<small>{s.url.startsWith('proje:') ? 'Sunucu gerekmez' : short(s.url)}</small></span></button>)}<Button small look="ghost" onClick={search}>Yeniden ara</Button></Empty>}
      {url && error && <Empty icon="alert" title="Sayfa açılamadı"><p>{short(url)}: {error}</p><div className="inline"><Button onClick={() => visit(url)}>Yeniden dene</Button><Button look="ghost" onClick={openTerminal}>Terminali aç</Button></div></Empty>}
    </div>
    {log && problems.length > 0 && <section className="console" aria-label="Konsol">
      <header><b className="grow">Konsol</b><Button small look="ghost" onClick={() => update({ problems: [] })}>Temizle</Button><Button small onClick={() => quote(`Önizleme konsolu, ${short(url)}`, problems.map(p => `[${p.level === 'error' ? 'hata' : 'uyarı'}] ${p.text}${p.where && ` (${p.where})`}`).join('\n').slice(0, 8000))}>Asistana sor</Button></header>
      <div className="scroll">{problems.map(p => <p key={p.text + p.where} data-level={p.level}><code>{p.text}</code><small>{p.where}{p.count > 1 && ` ×${p.count}`}</small></p>)}</div>
    </section>}
  </section>
}
