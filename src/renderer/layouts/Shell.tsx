import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { defaultLayout, type Layout } from '../../shared/constants/settings.ts'
import { Icon } from '../components/icons.tsx'
import { Loading } from '../components/ui.tsx'
import { BottomPanel } from '../features/bottom/BottomPanel.tsx'
import { ChangeDialog } from '../features/changes/ChangeDialog.tsx'
import { GitDialog } from '../features/git/GitDialog.tsx'
import { ChangelogDialog } from '../features/changelog/ChangelogDialog.tsx'
import { Chat } from '../features/chat/Chat.tsx'
import { Palette } from '../features/palette/Palette.tsx'
import { Preview } from '../features/preview/Preview.tsx'
import { ProjectDialog, ProjectsDialog, Welcome } from '../features/projects/Projects.tsx'
import { RightPanel } from '../features/right/RightPanel.tsx'
import { VaultDialog } from '../features/right/VaultNotes.tsx'
import { ExtensionsDialog } from '../features/extensions/ExtensionsDialog.tsx'
import { SettingsDialog } from '../features/settings/SettingsDialog.tsx'
import { Sidebar } from '../features/sidebar/Sidebar.tsx'
import { useWindow } from '../hooks/use.ts'
import { call, onEvent } from '../lib/api.ts'
import { comboFor, comboOf, shortcutIds, type ShortcutId } from '../lib/shortcuts.ts'
import { app, newChat, saveSetting, show, type Page } from '../stores/app.ts'
import { chatTab, closeTab, files, previewTab, saveFile, unsavedFiles } from '../stores/files.ts'
import { CenterTabs } from './CenterTabs.tsx'
import { Titlebar } from './Titlebar.tsx'

// Düzenleyici yalnız dosya açılınca yüklenir.
const EditorPane = lazy(() => import('../features/editor/EditorPane.tsx'))

export type Mode = 'wide' | 'mid' | 'narrow'
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, Math.max(min, max)))
const chatMin = 340

let beforeFocus: Layout | null = null
export function toggle(part: 'left' | 'right' | 'bottom' | 'focus', mode: Mode) {
  const { settings, page, overlay } = app.get()
  const layout = settings['appearance.layout']
  if (mode === 'narrow') return part === 'focus' ? app.set({ page: 'main' }) : app.set({ page: page === part ? 'main' : part })
  if (part === 'right' && mode === 'mid') return app.set({ overlay: !overlay })
  if (part === 'focus') {
    const open = layout.leftOpen || layout.rightOpen || layout.bottomOpen
    if (open) beforeFocus = layout
    const next = open ? { ...layout, leftOpen: false, rightOpen: false, bottomOpen: false } : beforeFocus ?? { ...layout, leftOpen: true, rightOpen: true }
    app.set({ overlay: false })
    return void saveSetting('appearance.layout', next)
  }
  void saveSetting('appearance.layout', { ...layout, [`${part}Open`]: !layout[`${part}Open`] })
}

export function Shell() {
  const { width, height } = useWindow()
  const ready = app.use(s => s.ready)
  const projectId = app.use(s => s.projectId)
  const saved = app.use(s => s.settings['appearance.layout']) ?? defaultLayout
  const motion = app.use(s => s.settings['appearance.motion'])
  const shortcuts = app.use(s => s.settings.shortcuts)
  const page = app.use(s => s.page)
  const overlay = app.use(s => s.overlay)
  const tab = files.use(s => s.tab)
  const preview = files.use(s => s.preview)
  const unsaved = files.use(s => unsavedFiles(s).length)
  const [drag, setDrag] = useState<Partial<Layout>>({})
  const layout = { ...saved, ...drag }
  const mode: Mode = width >= 1060 ? 'wide' : width >= 720 ? 'mid' : 'narrow'

  const right = mode === 'wide' && layout.rightOpen ? clamp(layout.right, 240, Math.min(460, width - chatMin - 210)) : 0
  const left = mode !== 'narrow' && layout.leftOpen ? clamp(layout.left, 200, Math.min(440, width - right - chatMin)) : 0
  const bottom = mode !== 'narrow' && layout.bottomOpen ? clamp(layout.bottom, 110, (height - 40) * 0.55) : 0

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const apply = () => { document.documentElement.dataset.motion = motion === 'off' || (motion !== 'on' && media.matches) ? 'off' : 'on' }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [motion])

  useEffect(() => {
    const run: Record<ShortcutId, () => void> = {
      newChat: () => void newChat(), palette: () => show({ kind: 'palette', mode: 'commands' }), files: () => { if (app.get().projectId) show({ kind: 'palette', mode: 'files' }) },
      find: () => {
        if (mode === 'narrow') app.set({ page: 'left' })
        else if (!app.get().settings['appearance.layout'].leftOpen) toggle('left', mode)
        requestAnimationFrame(() => document.getElementById('sohbet-ara')?.focus())
      },
      left: () => toggle('left', mode), right: () => toggle('right', mode), bottom: () => toggle('bottom', mode), focus: () => toggle('focus', mode), settings: () => show({ kind: 'settings', page: 'general' }),
      save: () => { const { tab, open } = files.get(); if (open[tab]) void saveFile(tab) }, closeTab: () => { const { tab } = files.get(); if (tab !== chatTab) void closeTab(tab) }
    }
    const keys = (event: globalThis.KeyboardEvent) => {
      const combo = comboOf(event)
      if (!combo || document.querySelector('dialog[open]') || (event.target as Element).closest?.('.xterm') && !event.ctrlKey) return
      const id = shortcutIds.find(id => comboFor(id, shortcuts ?? {}) === combo)
      const inEditor = !!(event.target as Element).closest?.('.monaco-editor')
      // Düzenleyicinin kendi araması var; öbür kısayollar ondan önce uygulamaya gelir.
      if (!id || (inEditor && id === 'find')) return
      event.preventDefault()
      if (inEditor) event.stopPropagation()
      run[id]()
    }
    // Bırakma alanı dışına düşen dosya pencereyi değiştirmesin.
    const block = (event: DragEvent) => event.preventDefault()
    const stop = onEvent(e => { if (e.type === 'preview.key') dispatchEvent(new KeyboardEvent('keydown', e)) })
    addEventListener('keydown', keys, true)
    addEventListener('dragover', block)
    addEventListener('drop', block)
    return () => { stop(); removeEventListener('keydown', keys, true); removeEventListener('dragover', block); removeEventListener('drop', block) }
  }, [mode, shortcuts])

  useEffect(() => { void call('app.unsaved', { count: unsaved }) }, [unsaved])

  if (!ready) return <div className="shell"><Titlebar mode={mode} /><Loading label="Açılıyor" /></div>
  const split = (key: 'left' | 'right' | 'bottom', value: number, label: string) => <Splitter key={key} name={key} value={value} label={label} onDrag={v => setDrag({ [key]: v })}
    onEnd={v => {
      if (v !== undefined) void saveSetting('appearance.layout', { ...app.get().settings['appearance.layout'], [key]: v })
      setDrag({})
    }} />
  const visible = (name: Page) => mode === 'narrow' && projectId ? page === name : true

  return <div className="shell" data-mode={mode} style={{ '--left': `${left}px`, '--right': `${right}px`, '--bottom': `${bottom}px` } as CSSProperties}>
    <Titlebar mode={mode} />
    {!projectId ? <Welcome /> : <>
      {mode === 'narrow' && <nav className="pages" aria-label="Görünüm">{([['left', 'Dosyalar', 'folder'], ['main', 'Sohbet', 'chat'], ['right', 'Ekip', 'users'], ['bottom', 'Değişiklikler', 'diff']] as const).map(([id, label, icon]) =>
        <button key={id} type="button" aria-pressed={page === id} aria-label={label} onClick={() => app.set({ page: id })}><Icon name={icon} /><span>{label}</span></button>)}</nav>}
      <div className="columns">
        {(mode === 'narrow' ? visible('left') : left > 0) && <aside className="left"><Sidebar /></aside>}
        {left > 0 && split('left', left, 'Sol panel genişliği')}
        {(mode !== 'narrow' || page === 'main' || page === 'bottom') && <main>
          {visible('main') && <><CenterTabs />
            <div className="center">
              <div data-off={tab !== chatTab || undefined}><Chat mode={mode} /></div>
              {preview && <div data-off={tab !== previewTab || undefined}><Preview /></div>}
              {tab !== chatTab && tab !== previewTab && <Suspense fallback={<Loading />}><EditorPane key={tab} path={tab} /></Suspense>}
            </div></>}
          {bottom > 0 && split('bottom', bottom, 'Alt panel yüksekliği')}
          {(mode === 'narrow' ? page === 'bottom' : bottom > 0) && <section className="bottom" aria-label="Alt panel"><BottomPanel /></section>}
        </main>}
        {right > 0 && split('right', right, 'Sağ panel genişliği')}
        {(mode === 'narrow' ? page === 'right' : right > 0 || (mode === 'mid' && overlay)) && <aside className={`right${mode === 'mid' ? ' over' : ''}`}><RightPanel /></aside>}
      </div>
    </>}
    <Views />
  </div>
}

function Views() {
  const view = app.use(s => s.view)
  switch (view?.kind) {
    case 'extensions': return <ExtensionsDialog tab={view.tab} />
    case 'settings': return <SettingsDialog page={view.page} />
    case 'palette': return <Palette key={view.mode} mode={view.mode} />
    case 'projects': return <ProjectsDialog />
    case 'project': return <ProjectDialog />
    case 'git': return <GitDialog />
    case 'vault': return <VaultDialog />
    case 'changelog': return <ChangelogDialog />
    case 'change': return <ChangeDialog checkpointId={view.checkpointId} fileId={view.fileId} />
    default: return null
  }
}

function Splitter({ name, value, label, onDrag, onEnd }: { name: 'left' | 'right' | 'bottom'; value: number; label: string; onDrag: (value: number) => void; onEnd: (value?: number) => void }) {
  const dragging = useRef<AbortController | null>(null)
  // Panel sürüklenirken kapanırsa (kısayol, daralan pencere) sürükleme kaydedilmeden biter.
  useEffect(() => () => {
    if (!dragging.current || dragging.current.signal.aborted) return
    dragging.current.abort()
    onEnd()
  }, [])
  const sign = name === 'left' ? 1 : -1
  const at =(e: { clientX: number; clientY: number }) => (name === 'bottom' ? e.clientY : e.clientX)
  /** Pencereden dinlenir: yakalama bir an kesilse de (başka pencere öne gelince olur) sürükleme bırakılana dek sürer. */
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) return
    dragging.current?.abort()
    const drag = dragging.current = new AbortController()
    const { signal } = drag
    const { pointerId, currentTarget: handle } = e
    const from = at(e)
    let now = value
    const sizeAt = (e: globalThis.PointerEvent) => value + (at(e) - from) * sign
    const end = (size: number) => {
      drag.abort()
      onEnd(size === value ? undefined : clamp(size, 0, 2000))
    }
    addEventListener('pointermove', e => {
      if (e.pointerId !== pointerId) return
      // Yakalama yokken pencere dışında bırakıldıysa haberi gelmez; düğmesiz ilk hareket bitirir.
      // Durum doğrudan sorulur: başlamadan kesilen yakalama için lostpointercapture olayı gelmez.
      if (!e.buttons && !handle.hasPointerCapture(pointerId)) return end(now)
      now = sizeAt(e)
      onDrag(now)
    }, { signal })
    // Son hareket olayı gelmese de bırakma konumu geçerlidir.
    addEventListener('pointerup', e => { if (e.pointerId === pointerId) end(sizeAt(e)) }, { signal })
    addEventListener('pointercancel', e => { if (e.pointerId === pointerId) end(now) }, { signal })
    handle.setPointerCapture(pointerId)
  }
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowRight: 16, ArrowDown: 16, ArrowLeft: -16, ArrowUp: -16 }[e.key]
    if (!step) return
    e.preventDefault()
    onEnd(value + step * sign)
  }
  return <div className={`splitter ${name}`} role="separator" tabIndex={0} aria-label={label} aria-orientation={name === 'bottom' ? 'horizontal' : 'vertical'} aria-valuenow={Math.round(value)}
    onKeyDown={keys} onDoubleClick={() => onEnd(defaultLayout[name])} onPointerDown={down} />
}
