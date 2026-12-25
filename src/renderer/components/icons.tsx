import type { ProviderId } from '../../shared/types/domain.ts'

const paths = {
  plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6 6 18', check: 'M5 12.5 10 17.5 19 7', minus: 'M5 12h14',
  back: 'M19 12H5M11 6l-6 6 6 6', camera: 'M4 8h3.500L9 5.500h6L16.500 8H20v11H4ZM15 13.200a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z', down: 'm6 9 6 6 6-6', right: 'm9 6 6 6-6 6', search: 'M17.5 11a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM16 16l4.5 4.5',
  more: 'M5 12h.01M12 12h.01M19 12h.01', send: 'M12 19V5M6 11l6-6 6 6', stop: 'M8 8h8v8H8z', arrowDown: 'M12 5v14M6 13l6 6 6-6',
  folder: 'M3 7a2 2 0 0 1 2-2h4.5l2 2.5H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z', folderPlus: 'M3 7a2 2 0 0 1 2-2h4.5l2 2.5H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM12 10.5v5M9.5 13h5',
  file: 'M6 3h8l5 5v13H6ZM14 3v5h5', filePlus: 'M6 3h8l5 5v13H6ZM14 3v5h5M12.5 12v5M10 14.5h5', clip: 'm20 11.5-8.2 8.2a5 5 0 0 1-7-7l8.4-8.4a3.3 3.3 0 0 1 4.7 4.7l-8.4 8.3a1.7 1.7 0 0 1-2.4-2.4l7.6-7.5',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  gauge: 'M4 18a9.5 9.5 0 1 1 16 0M12 14l4.5-5M12 15h.01', left: 'M4 5h16v14H4ZM9.5 5v14', rightPanel: 'M4 5h16v14H4ZM14.5 5v14', bottom: 'M4 5h16v14H4ZM4 14h16',
  chat: 'M20 12a7.5 7.5 0 0 1-11 6.6L4 20l1.4-4.6A7.5 7.5 0 1 1 20 12Z', edit: 'M4 20h4L19 9l-4-4L4 16ZM13 7l4 4', copy: 'M9 9h11v11H9ZM15 9V4H4v11h5', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  archive: 'M4 5h16v4H4ZM5.5 9v10h13V9M10 13h4', restore: 'M4 12a8 8 0 1 0 2.5-5.8L4 8.5M4 4v4.5h4.5', refresh: 'M20 11a8 8 0 1 0-1.5 5.7M20 5v6h-6', pin: 'M9 4h6l-1 6 3 3v1.5H7V13l3-3ZM12 14.5V20',
  star: 'm12 4 2.4 5.1 5.6.7-4.1 3.8 1.1 5.5-5-2.8-5 2.8 1.1-5.5L4 9.8l5.6-.7Z', branch: 'M7 8.5v7M9 6.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM9 17.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM19 6.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM17 8.5c0 4-4 4.5-8 7', export: 'M12 15V4M8 8l4-4 4 4M5 14v6h14v-6', undo: 'M9 7 4.5 11.5 9 16M5 11.5h9a5 5 0 0 1 0 10h-2',
  play: 'M8 5.5v13l10.5-6.5Z', pause: 'M9 6v12M15 6v12', clock: 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM12 7.5V12l3 2', alert: 'M12 4 2.8 19.5h18.4ZM12 10v4M12 17h.01', info: 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM12 11.5V16M12 8h.01',
  lock: 'M6 11h12v9H6ZM8.5 11V8a3.5 3.5 0 0 1 7 0v3', link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1', open: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6', diff: 'M8 5v6M5 8h6M13 17h6M18 5 6 19',
  terminal: 'M4 5h16v14H4ZM7.5 9.5 10 12l-2.5 2.5M12 15h4', users: 'M12.5 8.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM3.5 19a6 6 0 0 1 12 0M15.5 5.8a3 3 0 0 1 0 5.4M17.5 14.2a6 6 0 0 1 3 4.8', memory: 'M6 4h12v16l-6-4-6 4Z', focus: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  clipboard: 'M8 5H6v15h12V5h-2M9 3.5h6V7H9ZM9 11h6M9 15h4', layers: 'm12 4 8.5 4.5L12 13 3.5 8.5ZM4 12.5l8 4.2 8-4.2M4 16.3l8 4.2 8-4.2', server: 'M4 5h16v6H4ZM4 13h16v6H4ZM7.5 8h.01M7.5 16h.01', layout: 'M4 5h16v14H4ZM4 10h16M10 10v9',
  palette: 'M12 4a8 8 0 1 0 0 16c1.5 0 2-1 1.5-2.2-.6-1.4.3-2.8 2-2.8H18a2.5 2.5 0 0 0 2-2.5C20 7.5 16.5 4 12 4ZM8 11h.01M11 8h.01M15.5 8.5h.01', flask: 'M9.5 4h5M10.5 4v6L5.5 19a1 1 0 0 0 .9 1.5h11.2a1 1 0 0 0 .9-1.5l-5-9V4M8 15h8',
  eye: 'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6ZM14.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z', book: 'M12 6.5C10 5 7 4.5 4 5v13.5c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5ZM12 6.5V20', shield: 'M12 3.5 5 6v5.5c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6Z',
  command: 'M4 7h16M4 12h10M4 17h7', tool: 'M14.5 6.5a4 4 0 0 1 5-1l-2.7 2.7 1 1.8 2 .3 1-1a4 4 0 0 1-5.5 4.7L9 20.3a2 2 0 0 1-3-3l6.5-6.3a4 4 0 0 1 2-4.5Z', bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15ZM10 20.5h4', database: 'M19 6c0 1.7-3.1 3-7 3S5 7.7 5 6s3.1-3 7-3 7 1.3 7 3ZM5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3', keyboard: 'M3 7h18v11H3ZM7 11h.01M11 11h.01M15 11h.01M8 14.5h8'
}
export type IconName = keyof typeof paths
export const agentIcons: IconName[] = ['chat', 'clipboard', 'layers', 'server', 'layout', 'palette', 'flask', 'eye', 'book', 'gauge', 'shield', 'tool', 'database', 'star']
export const isIcon = (name: string): name is IconName => Object.hasOwn(paths, name)

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 2.6 : size > 20 ? 1.5 : 1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
}

export function Brand({ size = 18 }: { size?: number }) {
  return <svg className="icon" width={size * 1.4} height={size} viewBox="0 0 28 20" aria-hidden="true">
    <path d="M7 1h4L5 19H1Z" fill="var(--peach)" /><path d="M15 1h4l-6 18H9Z" fill="var(--lime)" /><path d="M23 1h4l-6 18h-4Z" fill="var(--sky)" />
  </svg>
}
export const ProviderMark = ({ id }: { id: ProviderId | null }) => id ? <span className={`mark ${id}`} aria-hidden="true" /> : <Brand size={11} />

const types: Record<string, [label: string, color: string]> = {
  js: ['JS', 'amber'], mjs: ['JS', 'amber'], cjs: ['JS', 'amber'], jsx: ['JX', 'sky'], ts: ['TS', 'sky'], tsx: ['TX', 'sky'], json: ['{}', 'amber'], html: ['<>', 'peach'], css: ['#', 'violet'], scss: ['#', 'rose'],
  md: ['M', 'slate'], py: ['PY', 'lime'], rs: ['RS', 'peach'], go: ['GO', 'teal'], java: ['JV', 'peach'], cs: ['C#', 'violet'], cpp: ['C+', 'sky'], c: ['C', 'sky'], php: ['PH', 'violet'], sql: ['SQ', 'teal'], sh: ['$', 'lime'], ps1: ['$', 'sky'], cmd: ['$', 'slate'],
  yml: ['Y', 'rose'], yaml: ['Y', 'rose'], toml: ['T', 'slate'], svg: ['◇', 'amber'], png: ['▣', 'teal'], jpg: ['▣', 'teal'], jpeg: ['▣', 'teal'], webp: ['▣', 'teal'], gif: ['▣', 'teal'], ico: ['▣', 'teal'], vue: ['V', 'lime']
}
export function FileIcon({ name, secret }: { name: string; secret?: boolean }) {
  if (secret) return <span className="ftype slate"><Icon name="lock" size={12} /></span>
  const type = types[name.slice(name.lastIndexOf('.') + 1).toLowerCase()]
  return type ? <span className={`ftype ${type[1]}`} aria-hidden="true">{type[0]}</span> : <span className="ftype plain"><Icon name="file" size={15} /></span>
}
