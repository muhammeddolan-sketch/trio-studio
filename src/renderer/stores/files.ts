import type { editor } from 'monaco-editor/editor.js'
import type { FileContent } from '../../shared/types/domain.ts'
import { attempt, choose, toast } from '../components/ui.tsx'
import { call } from '../lib/api.ts'
import { baseName, isImage } from '../lib/format.ts'
import { app } from './app.ts'
import { preview, visit } from './preview.ts'
import { createStore } from './store.ts'

/** Windows dosya adında iki nokta olamaz; bu iki sekme bir dosya yoluyla karışmaz. */
export const chatTab = ':sohbet'
export const previewTab = ':onizleme'

export interface OpenFile {
  /** Sekme kapanıp aynı yol yeniden açılırsa eski okuma yenisine karışmasın. */
  key: number
  /** Düzenleyicideki metnin dayandığı disk sürümü. */
  file: FileContent | null
  error: string | null
  /** Görselde ve metin olmayan dosyada yoktur. */
  model: editor.ITextModel | null
  dirty: boolean
  /** Açıkken dışarıda değişti veya silindi. */
  outside: FileContent | 'gone' | null
}
interface State { tab: string; tabs: string[]; preview: boolean; open: Record<string, OpenFile>; line: { path: string; line: number } | null }

const empty: State = { tab: chatTab, tabs: [], preview: false, open: {}, line: null }
export const files = createStore<State>(empty)
const { get, set } = files

/** Ekrandaki düzenleyici. Dosya dışarıda değişince imleç ve kaydırma yerinde kalsın diye bilinir. */
export const shown: { editor: editor.ICodeEditor | null } = { editor: null }
const savedVersion = new WeakMap<editor.ITextModel, number>()
let nextKey = 1

const patch = (path: string, change: Partial<OpenFile>) => set(s => (s.open[path] ? { open: { ...s.open, [path]: { ...s.open[path], ...change } } } : {}))
export const unsavedFiles = (s: State) => Object.keys(s.open).filter(path => s.open[path]!.dirty)

export function showChat() {
  set({ tab: chatTab })
  app.set({ page: 'main' })
  requestAnimationFrame(() => document.getElementById('istek')?.focus())
}
export function openPreview(url?: string) {
  if (url) visit(url)
  set({ tab: previewTab, preview: true })
  app.set({ view: null, page: 'main' })
}
export function openFile(path: string, line?: number) {
  app.set({ view: null, page: 'main' })
  const known = get().open[path]
  set(s => ({
    tab: path, line: line ? { path, line } : null,
    ...(known ? {} : { tabs: [...s.tabs, path], open: { ...s.open, [path]: { key: nextKey++, file: null, error: null, model: null, dirty: false, outside: null } } })
  }))
  if (!known) void load(path)
}

async function load(path: string) {
  const { key } = get().open[path]!
  const projectId = app.get().projectId!
  try {
    const file = await call('files.read', { projectId, path })
    const model = file.readonly || isImage(path) ? null : (await import('../features/editor/monaco.ts')).createModel(path, file.content)
    if (get().open[path]?.key !== key) return void model?.dispose()
    if (model) {
      savedVersion.set(model, model.getAlternativeVersionId())
      model.onDidChangeContent(() => {
        const at = Object.keys(get().open).find(p => get().open[p]!.model === model)
        const dirty = model.getAlternativeVersionId() !== savedVersion.get(model)
        if (at && get().open[at]!.dirty !== dirty) patch(at, { dirty })
      })
    }
    patch(path, { file, model, error: null, dirty: false, outside: null })
  } catch (error) { if (get().open[path]?.key === key) patch(path, { error: (error as Error).message }) }
}

// Kaydetme ve diskten yenileme sıraya girer: kendi yazdığımız dosya "dışarıda değişti" sayılmaz.
let queue: Promise<unknown> = Promise.resolve()
const inOrder = <T,>(run: () => Promise<T>) => { const next = queue.then(run); queue = next.catch(() => {}); return next }

async function write(path: string) {
  const entry = get().open[path]
  if (!entry?.model || !entry.file) return false
  if (entry.outside === 'gone') { toast('Diskte böyle bir dosya yok. Önce "Yeniden oluştur"u seç.', 'error'); return false }
  if (!entry.dirty) return true
  const { model, file } = entry
  const version = model.getAlternativeVersionId()
  const content = model.getValue(undefined, true)
  const hash = await attempt(() => call('files.write', { projectId: app.get().projectId!, path, content, hash: file.hash }))
  if (!hash) { await recheck(path); return false }
  savedVersion.set(model, version)
  patch(path, { file: { ...file, content, hash, size: new Blob([content]).size }, dirty: model.getAlternativeVersionId() !== version, outside: null })
  return true
}
export const saveFile = (path: string) => inOrder(() => write(path))

/** Diskteki dosyayı düzenleyicideki sürümle karşılaştırır. Kaydedilmemiş metnin üstüne yazmaz, yalnız haber verir. */
async function recheck(path: string) {
  const before = get().open[path]
  if (!before) return
  const next = await call('files.read', { projectId: app.get().projectId!, path }).catch(() => null)
  const entry = get().open[path]
  if (entry?.key !== before.key) return
  if (!next) patch(path, { outside: 'gone' })
  else if (next.hash === entry.file?.hash) { if (entry.outside) patch(path, { outside: null }) }
  else if (entry.dirty) patch(path, { outside: next })
  else takeDisk(path, next)
}
export function takeDisk(path: string, next: FileContent) {
  const { model } = get().open[path]!
  if (!model || next.readonly) {
    patch(path, { model: null, file: next, dirty: false, outside: null })
    retire(model)
    if (!next.readonly && !isImage(path)) void load(path)
    return
  }
  const view = shown.editor?.getModel() === model ? shown.editor.saveViewState() : null
  model.setValue(next.content)
  if (view) shown.editor!.restoreViewState(view)
  savedVersion.set(model, model.getAlternativeVersionId())
  patch(path, { file: next, dirty: false, outside: null })
}
/** Kullanıcı kendi sürümünü seçti: diskteki yeni sürüm geri dönüş noktasında kalır, üstüne bu yazılır. */
export const keepMine = (path: string) => inOrder(async () => {
  const { outside, file } = get().open[path]!
  if (outside === 'gone') {
    const projectId = app.get().projectId!
    const made = await attempt(async () => { await call('files.create', { projectId, path, dir: false }); return call('files.read', { projectId, path }) })
    if (!made) return
    patch(path, { file: made, outside: null, dirty: true })
  } else if (outside) patch(path, { file: { ...file!, hash: outside.hash }, outside: null, dirty: true })
  await write(path)
})
export function filesChanged(dirs: string[]) {
  for (const path of Object.keys(get().open)) if (!dirs.length || dirs.some(d => !d || path.startsWith(`${d}/`))) void inOrder(() => recheck(path))
}

// Düzenleyici metni bıraktıktan sonra; ekrandan çizimle birlikte iner.
const retire = (model?: editor.ITextModel | null) => { if (model) setTimeout(() => model.dispose()) }
function drop(paths: string[]) {
  const { tabs, tab, open, preview } = get()
  const left = tabs.filter(p => !paths.includes(p))
  const next = paths.includes(tab) ? left[Math.min(tabs.indexOf(tab), left.length - 1)] ?? (preview ? previewTab : chatTab) : tab
  set({ tabs: left, tab: next, open: Object.fromEntries(Object.entries(open).filter(([p]) => !paths.includes(p))) })
  for (const path of paths) retire(open[path]?.model)
}
/** Kaydedilmemişleri sorar. Kullanıcı vazgeçerse false döner. */
async function settle(paths: string[]) {
  const dirty = paths.filter(p => get().open[p]?.dirty)
  if (!dirty.length) return true
  const one = dirty.length === 1
  const answer = await choose({
    title: one ? `${baseName(dirty[0]!)} kaydedilsin mi?` : `${dirty.length} dosya kaydedilsin mi?`,
    text: `${one ? '' : `${dirty.map(baseName).join(', ')}. `}Kaydetmezsen son değişikliklerin kaybolur.`, action: 'Kaydet', other: 'Kaydetme'
  })
  if (answer === 'action') for (const path of dirty) if (!await saveFile(path)) return false
  return !!answer
}
export async function closeTab(id: string) {
  if (id === previewTab) return set(s => ({ preview: false, tab: s.tab === previewTab ? s.tabs.at(-1) ?? chatTab : s.tab }))
  if (await settle([id])) drop([id])
}
/** Proje değişmeden önce çağrılır. */
export async function leaveFiles() {
  if (!await settle(get().tabs)) return false
  drop(get().tabs)
  set(empty)
  preview.set({ url: '' })
  return true
}
const inside = (path: string, parent: string) => path === parent || path.startsWith(`${parent}/`)
/** Ağaçtan çöpe taşınan dosyanın sekmesi kapanır; kaydedilmemiş metin varsa kalır. */
export const forgetPath = (path: string) => drop(get().tabs.filter(p => inside(p, path) && !get().open[p]!.dirty))
export function movePath(from: string, to: string) {
  if (!get().tabs.some(p => inside(p, from))) return
  const next = (p: string) => (inside(p, from) ? to + p.slice(from.length) : p)
  set(s => ({ tabs: s.tabs.map(next), tab: next(s.tab), open: Object.fromEntries(Object.entries(s.open).map(([p, f]) => [next(p), f])) }))
  void import('../features/editor/monaco.ts').then(({ setLanguage }) => { for (const [p, f] of Object.entries(get().open)) if (f.model && inside(p, to)) setLanguage(f.model, p) })
}
