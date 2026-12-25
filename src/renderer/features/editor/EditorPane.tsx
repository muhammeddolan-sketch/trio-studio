import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { pageUrl } from '../../../shared/text.ts'
import { Icon } from '../../components/icons.tsx'
import { openMenu } from '../../components/popover.tsx'
import { attempt, Button, confirm, Empty, IconButton, Loading, toast } from '../../components/ui.tsx'
import { call } from '../../lib/api.ts'
import { baseName, bytes, dateTime, isImage, isPage, parentName } from '../../lib/format.ts'
import { addFile, app, currentDraft, dropFile, quote } from '../../stores/app.ts'
import { closeTab, files, keepMine, openPreview, saveFile, shown, takeDisk } from '../../stores/files.ts'
import { createModel, editor, options } from './monaco.ts'

const views = new WeakMap<editor.ITextModel, editor.ICodeEditorViewState>()
const range = (line: number) => ({ startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 1 })

/** Sekmedeki dosya. Metin modelde yaşar; sekme değişince düzenleyici kapanır, metin ve geri alma geçmişi kalır. */
export default function EditorPane({ path }: { path: string }) {
  const { file, model, dirty, outside, error } = files.use(s => s.open[path])!
  const target = files.use(s => s.line)
  const projectId = app.use(s => s.projectId)!
  const inTask = app.use(s => currentDraft(s).files.includes(path))
  const fontSize = app.use(s => s.settings['editor.fontSize'])
  const wrap = app.use(s => s.settings['editor.wordWrap'])
  const host = useRef<HTMLDivElement>(null)
  const [picked, setPicked] = useState(false)
  const [other, setOther] = useState<{ title: string; text: string } | null>(null)
  const ask = () => {
    const selection = shown.editor!.getSelection()!
    const [from, to] = [selection.startLineNumber, selection.endLineNumber]
    quote(`${path}, ${from === to ? `${from}. satır` : `${from}-${to}. satırlar`}`, model!.getValueInRange(selection).slice(0, 8000))
  }

  useLayoutEffect(() => {
    if (!model) return
    const shared = { ...options(fontSize, wrap), ariaLabel: path }
    let close: () => void
    let current: editor.ICodeEditor
    if (other) {
      const original = createModel(path, other.text)
      const diff = editor.createDiffEditor(host.current!, { ...shared, originalEditable: false, renderOverviewRuler: false, ignoreTrimWhitespace: false, renderSideBySideInlineBreakpoint: 720, hideUnchangedRegions: { enabled: true } })
      // Görünüm modeli elle kapatılır: bırakılırsa süren hesap, silinen metni bulamayıp hata verir.
      const compared = diff.createViewModel({ original, modified: model })
      diff.setModel(compared)
      current = diff.getModifiedEditor()
      close = () => { diff.setModel(null); compared.dispose(); diff.dispose(); original.dispose() }
    } else {
      const single = editor.create(host.current!, { ...shared, model })
      const view = views.get(model)
      if (view) single.restoreViewState(view)
      // Ağaçta ok tuşlarıyla gezen kullanıcının odağı alınmaz.
      if (!document.activeElement?.closest('.tree')) single.focus()
      current = single
      close = () => { const state = single.saveViewState(); if (state) views.set(model, state); single.dispose() }
    }
    shown.editor = current
    setPicked(false)
    current.onDidChangeCursorSelection(e => setPicked(!e.selection.isEmpty() && current.hasTextFocus()))
    current.onContextMenu(({ event, target }) => {
      if (target.position && !current.getSelection()!.containsPosition(target.position)) current.setPosition(target.position)
      const act = (id: string) => () => { current.focus(); current.trigger('menu', id, null) }
      const none = current.getSelection()!.isEmpty()
      openMenu({ x: event.posx, y: event.posy }, [
        { label: 'Kes', disabled: none, run: act('editor.action.clipboardCutAction') }, { label: 'Kopyala', disabled: none, run: act('editor.action.clipboardCopyAction') }, { label: 'Yapıştır', run: act('editor.action.clipboardPasteAction') },
        'sep', { label: 'Tümünü seç', run: act('editor.action.selectAll') }, { label: 'Bul ve değiştir', run: act('editor.action.startFindReplaceAction') },
        ...(none ? [] : ['sep' as const, { label: 'Seçimi asistana gönder', run: ask }])
      ])
    })
    return () => { shown.editor = null; close() }
  }, [model, other, fontSize, wrap])

  useEffect(() => {
    if (!model || !shown.editor || target?.path !== path) return
    const current = shown.editor
    const line = Math.min(target.line, model.getLineCount())
    current.setPosition({ lineNumber: line, column: 1 })
    current.revealLineInCenter(line)
    const mark = current.createDecorationsCollection([{ range: range(line), options: { isWholeLine: true, className: 'line-mark' } }])
    current.onDidChangeCursorPosition(() => mark.clear())
    files.set({ line: null })
  }, [target, model])

  const versions = async (anchor: Element) => {
    const list = await attempt(() => call('checkpoints.list', { projectId, path }))
    const old = (list ?? []).flatMap(c => c.files.filter(f => f.path === path && !['pending', 'rejected'].includes(f.status)).map(f => ({ ...f, name: c.name, at: c.createdAt }))).slice(0, 12)
    openMenu(anchor, [
      ...(dirty ? [{ label: 'Diskteki sürüm', hint: 'Kaydedilmemiş değişiklikleri gösterir', run: () => setOther({ title: 'Diskteki sürüm', text: file!.content }) }] : []),
      ...(old.length ? [{ heading: 'Değişiklikten önceki hali' }] : []),
      ...old.map(v => ({ label: v.name, hint: dateTime(v.at), run: () => void attempt(async () => setOther({ title: `${dateTime(v.at)} öncesi`, text: (await call('checkpoints.diff', { fileId: v.id })).before })) })),
      ...(!dirty && !old.length ? [{ label: 'Önceki sürüm yok', disabled: true, run: () => {} }] : [])
    ], { label: 'Sürümler' })
  }
  const discard = async () => {
    if (outside && outside !== 'gone' && await confirm({ title: 'Diskteki sürüm alınsın mı?', text: 'Kaydetmediğin değişiklikler silinir.', action: 'Diskteki sürümü al', danger: true })) { setOther(null); takeDisk(path, outside) }
  }

  return <section className="editor" aria-label={path}>
    <header className="pane-bar">
      <span className="grow path" title={path}>{parentName(path) && `${parentName(path)}/`}<b>{baseName(path)}</b></span>
      {file && <small className="wide-only">{bytes(file.size)}</small>}
      {dirty && <Button small look="primary" onClick={() => saveFile(path)}>Kaydet</Button>}
      <Button small look="ghost" icon={inTask ? 'check' : 'plus'} aria-pressed={inTask} onClick={() => (inTask ? dropFile(path) : addFile(path))}>{inTask ? 'Görevde' : 'Göreve ekle'}</Button>
      {model && <IconButton icon="clock" label="Sürümler" onClick={e => void versions(e.currentTarget)} />}
      <IconButton icon="more" label="Diğer işlemler" onClick={e => openMenu(e.currentTarget, [
        ...(isPage(path) ? [{ label: 'Önizlemede aç', icon: 'eye' as const, run: () => openPreview(pageUrl(projectId, path)) }] : []),
        { label: 'Klasörde göster', icon: 'open', run: () => void attempt(() => call('files.reveal', { projectId, path })) },
        { label: 'Yolu kopyala', icon: 'copy', run: () => void navigator.clipboard.writeText(path).then(() => toast('Yol kopyalandı')) }])} />
    </header>
    {outside && <div className="notice" role="status"><Icon name="alert" />{outside === 'gone'
      ? <><span>Dosya silinmiş veya taşınmış.</span>{model && <Button small look="ghost" onClick={() => keepMine(path)}>Yeniden oluştur</Button>}<Button small onClick={() => closeTab(path)}>Sekmeyi kapat</Button></>
      : <><span>Dosya diskte değişti. Buradaki değişikliklerin kaydedilmedi.</span><Button small look="ghost" onClick={() => setOther({ title: 'Diskteki yeni sürüm', text: outside.content })}>Karşılaştır</Button><Button small look="ghost" onClick={discard}>Diskteki sürümü al</Button><Button small onClick={() => keepMine(path)}>Benimkini yaz</Button></>}</div>}
    {other && <div className="notice calm"><span>Solda: {other.title}. Sağdaki metin düzenlenebilir.</span><Button small onClick={() => setOther(null)}>Karşılaştırmayı kapat</Button></div>}
    {error ? <Empty icon="alert" title="Dosya açılamadı"><p>{error}</p></Empty>
      : !file ? <Loading />
        : isImage(path) ? <div className="image-view"><img src={`/dosya/${projectId}/${path.split('/').map(encodeURIComponent).join('/')}?${file.hash}`} alt={path} /></div>
          : file.readonly ? <Empty icon="file" title={file.readonly} />
            : <div ref={host} className="editor-host" />}
    {picked && <Button small className="editor-ask" onClick={ask}>Seçimi asistana gönder</Button>}
  </section>
}
