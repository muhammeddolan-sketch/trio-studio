import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { pageUrl } from '../../../shared/text.ts'
import type { FileEntry } from '../../../shared/types/domain.ts'
import { FileIcon, Icon } from '../../components/icons.tsx'
import { openMenu } from '../../components/popover.tsx'
import { attempt, Check, confirm, IconButton, prompt, SearchInput, toast, VirtualList } from '../../components/ui.tsx'
import { useDebounced, useQuery } from '../../hooks/use.ts'
import { call, onEvent } from '../../lib/api.ts'
import { baseName, isPage, parentName } from '../../lib/format.ts'
import { addFile, app, currentDraft, editDraft } from '../../stores/app.ts'
import { forgetPath, movePath, openFile, openPreview } from '../../stores/files.ts'

interface Row { entry: FileEntry; depth: number }

export function FileTree({ projectId }: { projectId: string }) {
  const [dirs, setDirs] = useState<Record<string, FileEntry[]>>({})
  const [open, setOpen] = useState<Set<string>>(new Set(['']))
  const [query, setQuery] = useState('')
  const [onlySelected, setOnlySelected] = useState(false)
  const selected = app.use(s => currentDraft(s).files)
  const index = app.use(s => s.index)
  const text = useDebounced(query.trim(), 150)
  const opened = useRef(open)
  opened.current = open

  const load = useCallback(async (dir: string) => {
    const entries = await call('files.list', { projectId, dir }).catch(() => null)
    setDirs(d => { if (entries) return { ...d, [dir]: entries }; const { [dir]: _, ...rest } = d; return rest })
  }, [projectId])
  useEffect(() => {
    void load('')
    return onEvent(e => { if (e.type === 'files' && e.projectId === projectId) for (const dir of new Set(['', ...e.dirs])) if (opened.current.has(dir)) void load(dir) })
  }, [load, projectId])

  const [hits] = useQuery(() => (text ? call('files.search', { projectId, query: text }) : Promise.resolve([])), [text, projectId])
  const rows = useMemo(() => {
    const plain = (path: string): Row => ({ depth: 0, entry: { path, name: baseName(path), dir: false, size: 0, secret: false } })
    if (onlySelected) return selected.map(plain)
    if (text) return (hits ?? []).map(h => plain(h.path))
    const out: Row[] = []
    const walk = (dir: string, depth: number) => { for (const entry of dirs[dir] ?? []) { out.push({ entry, depth }); if (entry.dir && open.has(entry.path)) walk(entry.path, depth + 1) } }
    walk('', 0)
    return out
  }, [dirs, open, text, hits, onlySelected, selected])
  useEffect(() => { if (!selected.length) setOnlySelected(false) }, [selected.length])

  const flip = (path: string) => {
    if (!open.has(path)) void load(path)
    setOpen(s => { const next = new Set(s); if (!next.delete(path)) next.add(path); return next })
  }
  const create = async (dir: string, folder: boolean) => {
    const name = await prompt({ title: folder ? 'Yeni klasör' : 'Yeni dosya', text: dir ? `Konum: ${dir}` : undefined, label: 'Ad', action: 'Oluştur' })
    if (!name) return
    if (dir && !open.has(dir)) flip(dir)
    if (await attempt(async () => { await call('files.create', { projectId, path: dir ? `${dir}/${name}` : name, dir: folder }); return true })) await load(dir)
  }
  const menu = (entry: FileEntry | null, anchor: Element | { x: number; y: number }) => {
    const dir = !entry ? '' : entry.dir ? entry.path : parentName(entry.path)
    openMenu(anchor, [
      ...(entry && !entry.dir && !entry.secret ? [{ label: 'Göreve ekle', icon: 'plus' as const, run: () => addFile(entry.path) }, ...(isPage(entry.path) ? [{ label: 'Önizlemede aç', icon: 'eye' as const, run: () => openPreview(pageUrl(projectId, entry.path)) }] : []), 'sep' as const] : []),
      { label: 'Yeni dosya', icon: 'filePlus', run: () => void create(dir, false) }, { label: 'Yeni klasör', icon: 'folderPlus', run: () => void create(dir, true) },
      ...(entry ? [
        { label: 'Yolu kopyala', icon: 'copy' as const, run: () => void navigator.clipboard.writeText(entry.path).then(() => toast('Yol kopyalandı')) },
        { label: 'Klasörde göster', icon: 'open' as const, run: () => void attempt(() => call('files.reveal', { projectId, path: entry.path })) },
        'sep' as const,
        { label: 'Yeniden adlandır', icon: 'edit' as const, run: async () => {
          const name = await prompt({ title: 'Yeniden adlandır', label: 'Yeni ad', value: entry.name, action: 'Kaydet' })
          const to = parentName(entry.path) ? `${parentName(entry.path)}/${name}` : name!
          if (name && name !== entry.name) await attempt(async () => { await call('files.rename', { projectId, from: entry.path, to }); movePath(entry.path, to); await load(parentName(entry.path)) })
        } },
        { label: 'Çöpe taşı', icon: 'trash' as const, danger: true, run: async () => {
          if (await confirm({ title: `"${entry.name}" çöpe taşınsın mı?`, text: 'Windows Geri Dönüşüm Kutusu\'ndan geri alabilirsin.', action: 'Çöpe taşı', danger: true })) await attempt(async () => { await call('files.trash', { projectId, path: entry.path }); forgetPath(entry.path); await load(parentName(entry.path)) })
        } }
      ] : ['sep' as const, { label: 'Yenile', icon: 'refresh' as const, run: () => { for (const dir of open) void load(dir); void attempt(() => call('index.refresh', { projectId })) } }])
    ])
  }

  return <div className="tree-box">
    <div className="tree-tools"><SearchInput value={query} onChange={setQuery} placeholder="Dosya ara" /><IconButton icon="more" label="Dosya işlemleri" onClick={e => menu(null, e.currentTarget)} /></div>
    <VirtualList className="tree" label="Proje dosyaları" items={rows} row={28} render={({ entry, depth }) => {
      const checked = selected.includes(entry.path)
      return <div key={entry.path} className="row file" data-checked={checked || undefined} style={{ paddingLeft: 4 + Math.min(depth, 12) * 12 }} title={entry.path}
        onContextMenu={e => { e.preventDefault(); menu(entry, { x: e.clientX, y: e.clientY }) }}>
        <button type="button" className="row-main" aria-expanded={entry.dir ? open.has(entry.path) : undefined} onClick={() => (entry.dir ? flip(entry.path) : entry.secret ? toast('Gizli dosya. Açılmaz ve asistanlara gönderilmez.') : openFile(entry.path))}>
          {entry.dir ? <><Icon name="right" size={11} /><span className="ftype folder"><Icon name="folder" size={15} /></span></> : <><span className="tree-gap" /><FileIcon name={entry.name} secret={entry.secret} /></>}
          <span className="grow">{entry.name}{(text || onlySelected) && parentName(entry.path) && <small>{parentName(entry.path)}</small>}</span>
        </button>
        {!entry.dir && !entry.secret && <Check checked={checked} label={`${entry.name}: göreve ekle`} onChange={on => (on ? addFile(entry.path) : editDraft({ files: selected.filter(p => p !== entry.path) }))} />}
      </div>
    }} />
    {!rows.length && <p className="faint pad">{text ? 'Eşleşen dosya yok' : dirs[''] ? 'Klasör boş' : 'Okunuyor'}</p>}
    <div className="tree-foot">
      {selected.length > 0 ? <><button type="button" className="link" aria-pressed={onlySelected} onClick={() => setOnlySelected(!onlySelected)}>{onlySelected ? 'Tüm dosyalar' : `${selected.length} seçili`}</button><button type="button" className="link" onClick={() => editDraft({ files: [] })}>Temizle</button></>
        : <span>{index?.state === 'scanning' ? 'Dizin güncelleniyor' : index?.state === 'error' ? `Dizin hatası: ${index.error}` : `${index?.files ?? 0} dosya${index?.truncated ? ' (sınıra ulaşıldı)' : ''}`}</span>}
    </div>
  </div>
}
