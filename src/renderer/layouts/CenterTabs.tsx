import { FileIcon, Icon, type IconName } from '../components/icons.tsx'
import { baseName, parentName } from '../lib/format.ts'
import { chatTab, closeTab, files, previewTab } from '../stores/files.ts'

/** Dosya veya önizleme açılmadıkça görünmez. */
export function CenterTabs() {
  const { tab, tabs, preview, open } = files.use(s => s)
  if (!tabs.length && !preview) return null
  const fixed = (id: string, label: string, icon: IconName) => ({ id, label, icon: <Icon name={icon} size={14} />, dirty: false, hint: '' })
  const items = [
    fixed(chatTab, 'Sohbet', 'chat'),
    ...tabs.map(path => ({
      id: path, label: baseName(path), icon: <FileIcon name={path} />, dirty: open[path]!.dirty,
      hint: tabs.some(p => p !== path && baseName(p) === baseName(path)) ? parentName(path) || 'kök' : ''
    })),
    ...(preview ? [fixed(previewTab, 'Önizleme', 'eye')] : [])
  ]
  return <nav className="center-tabs" aria-label="Açık sekmeler" onWheel={e => { e.currentTarget.scrollLeft += e.deltaY }}>{items.map(({ id, label, icon, dirty, hint }) =>
    <span key={id} data-current={id === tab || undefined} ref={el => { if (id === tab) el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }} onAuxClick={e => { if (e.button === 1 && id !== chatTab) void closeTab(id) }}>
      <button type="button" aria-current={id === tab ? 'page' : undefined} title={id === chatTab || id === previewTab ? undefined : id} onClick={() => files.set({ tab: id })}>{icon}<span>{label}</span>{hint && <small>{hint}</small>}</button>
      {id !== chatTab && <button type="button" className="tab-close" data-dirty={dirty || undefined} aria-label={`${label}: ${dirty ? 'kaydedilmedi, kapat' : 'kapat'}`} onClick={() => void closeTab(id)}><Icon name="close" size={12} /></button>}
    </span>)}</nav>
}
