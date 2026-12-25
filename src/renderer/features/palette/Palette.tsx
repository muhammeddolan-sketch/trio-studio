import { useEffect, useMemo, useState } from 'react'
import { FileIcon, Icon, type IconName } from '../../components/icons.tsx'
import { Dialog, Input } from '../../components/ui.tsx'
import { useDebounced, useQuery } from '../../hooks/use.ts'
import { call } from '../../lib/api.ts'
import { baseName, parentName } from '../../lib/format.ts'
import { comboFor, type ShortcutId } from '../../lib/shortcuts.ts'
import { app, createProject, newChat, openConversation, openProject, pickProject, show, type SettingsPage } from '../../stores/app.ts'
import { openFile, openPreview } from '../../stores/files.ts'
import { settingsPages } from '../settings/pages.ts'

interface Item { key: string; label: string; hint?: string; icon?: IconName; file?: string; combo?: string; run: () => void }

export function Palette({ mode }: { mode: 'commands' | 'files' }) {
  const { projects, conversations, projectId, settings, index } = app.use(s => s)
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const text = useDebounced(query.trim(), 120)
  const [files] = useQuery(async () => (mode === 'files' && projectId && text ? call('files.search', { projectId, query: text }) : []), [text, projectId, mode])
  const [symbols] = useQuery(async () => (mode === 'files' && projectId && text.length > 1 ? call('files.symbols', { projectId, query: text }) : []), [text, projectId, mode])
  const items = useMemo<Item[]>(() => {
    if (mode === 'files') return [
      ...(files ?? []).slice(0, 40).map(f => ({ key: f.path, label: baseName(f.path), hint: parentName(f.path), file: f.path, run: () => openFile(f.path) })),
      ...(symbols ?? []).slice(0, 20).map(s => ({ key: `${s.path}:${s.line}:${s.name}`, label: s.name, hint: `${s.path}:${s.line}`, icon: 'layers' as const, run: () => openFile(s.path, s.line) }))
    ]
    const combo = (id: ShortcutId) => comboFor(id, settings.shortcuts)
    const all: Item[] = [
      ...(projectId ? [{ key: 'new', label: 'Yeni sohbet', icon: 'plus' as const, combo: combo('newChat'), run: () => void newChat() }, { key: 'files', label: 'Dosya ara', icon: 'search' as const, combo: combo('files'), run: () => show({ kind: 'palette', mode: 'files' }) },
        { key: 'git', label: 'Git: değişiklikler ve commit', icon: 'branch' as const, run: () => show({ kind: 'git' }) }, { key: 'preview', label: 'Önizleme', icon: 'eye' as const, run: () => openPreview() },
        { key: 'project', label: 'Proje ayarları', icon: 'settings' as const, run: () => show({ kind: 'project' }) }] : []),
      { key: 'extensions', label: "Eklentiler: skill'ler ve bağlantılar", icon: 'book', run: () => show({ kind: 'extensions', tab: 'skills' }) },
      { key: 'open', label: 'Klasör aç', icon: 'folder', run: () => void pickProject() }, { key: 'create', label: 'Yeni proje', icon: 'folderPlus', run: () => void createProject() },
      ...conversations.filter(c => !c.archivedAt).map(c => ({ key: c.id, label: c.title, hint: 'Sohbet', icon: 'chat' as const, run: () => void openConversation(c.id) })),
      ...projects.filter(p => !p.archivedAt && p.id !== projectId).map(p => ({ key: p.id, label: p.name, hint: 'Proje', icon: 'folder' as const, run: () => void openProject(p.id) })),
      ...(Object.entries(settingsPages) as [SettingsPage, { label: string; icon: IconName }][]).map(([page, p]) => ({ key: page, label: `Ayarlar: ${p.label}`, icon: p.icon, run: () => show({ kind: 'settings', page }) }))
    ]
    const parts = query.toLocaleLowerCase('tr').split(/\s+/).filter(Boolean)
    return all.filter(i => parts.every(p => i.label.toLocaleLowerCase('tr').includes(p))).slice(0, 60)
  }, [mode, files, symbols, projects, conversations, projectId, query, settings.shortcuts])
  useEffect(() => setAt(0), [query, items.length])
  const run = (item?: Item) => { if (item) { show(null); item.run() } }
  return <Dialog title={mode === 'files' ? 'Dosya ara' : 'Komut paleti'} onClose={() => show(null)}>
    <div className="palette">
      <Input data-autofocus="" value={query} role="combobox" aria-expanded aria-controls="palet" aria-activedescendant={items[at] ? `palet-${at}` : undefined} placeholder={mode === 'files' ? 'Dosya, fonksiyon veya sınıf adı' : 'Komut, sohbet, proje veya ayar'} aria-label="Ara" onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (step && items.length) { e.preventDefault(); setAt((at + step + items.length) % items.length) } if (e.key === 'Enter') { e.preventDefault(); run(items[at]) } }} />
      <div id="palet" role="listbox" className="scroll" aria-label="Sonuçlar">{items.map((i, n) => <button key={i.key} id={`palet-${n}`} type="button" role="option" tabIndex={-1} aria-selected={n === at} ref={el => { if (n === at) el?.scrollIntoView({ block: 'nearest' }) }} onPointerMove={() => { if (n !== at) setAt(n) }} onClick={() => run(i)}>
        {i.file ? <FileIcon name={i.file} /> : <Icon name={i.icon!} />}<span className="grow">{i.label}</span>{i.hint && <small>{i.hint}</small>}{i.combo && <kbd>{i.combo}</kbd>}</button>)}
        {!items.length && <p className="faint pad">{mode === 'files' && !text ? 'Aramak için yaz' : mode === 'files' && index?.state === 'scanning' ? 'Dosyalar taranıyor, sonuçlar birazdan gelir' : 'Sonuç yok'}</p>}</div>
    </div>
  </Dialog>
}
