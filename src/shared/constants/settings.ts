import type { ActionKind, ProviderId, Verdict } from '../types/domain.ts'
import { s, type Schema } from '../schemas/schema.ts'

export interface Layout {
  left: number
  right: number
  bottom: number
  leftOpen: boolean
  rightOpen: boolean
  bottomOpen: boolean
}
export const defaultLayout: Layout = { left: 264, right: 288, bottom: 240, leftOpen: true, rightOpen: true, bottomOpen: false }

const def = <T>(value: T, schema: Schema<T>) => ({ value, schema })
const text = () => s.nullable(s.string(400))
/** Komut, paket ve push için genel "hep izin ver" yok: tam izin yalnız proje bazında ve uyarısı onaylanarak verilir. */
const askOrDeny = () => s.oneOf('ask', 'deny') as Schema<Verdict>
const verdict = () => s.oneOf('allow', 'ask', 'deny') as Schema<Verdict>

const byName = <T>(entry: Schema<T>): Schema<Record<string, T>> => ({
  parse(value, path = '') {
    if (typeof value !== 'object' || value === null || Array.isArray(value) || Object.keys(value).length > 200) throw new Error(`Geçersiz girdi: ${path}`)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, entry.parse(v, path)]))
  }
})

export const settingDefs = {
  'general.confirmClose': def(true, s.boolean()),
  'general.openLast': def(true, s.boolean()),
  'general.autoUpdate': def(true, s.boolean()),
  'appearance.motion': def<'auto' | 'on' | 'off'>('auto', s.oneOf('auto', 'on', 'off')),
  'appearance.scale': def(1, s.number(0.8, 2)),
  'appearance.layout': def(defaultLayout, s.object({
    left: s.number(0, 2000), right: s.number(0, 2000), bottom: s.number(0, 2000),
    leftOpen: s.boolean(), rightOpen: s.boolean(), bottomOpen: s.boolean()
  }) as Schema<Layout>),
  'providers.apiKeys': def(false, s.boolean()),
  'providers.coordinator': def({ provider: 'claude', model: 'claude-opus-5-6' } as { provider: ProviderId; model: string }, s.object({
    provider: s.oneOf('claude', 'codex', 'antigravity'), model: s.string(400, 1)
  })),
  'providers.claude.enabled': def(true, s.boolean()),
  'providers.claude.path': def<string | null>(null, text()),
  'providers.claude.model': def<string | null>(null, text()),
  'providers.claude.medium': def<string | null>(null, text()),
  'providers.claude.light': def<string | null>(null, text()),
  'providers.codex.enabled': def(true, s.boolean()),
  'providers.codex.path': def<string | null>(null, text()),
  'providers.codex.model': def<string | null>(null, text()),
  'providers.codex.medium': def<string | null>(null, text()),
  'providers.codex.light': def<string | null>(null, text()),
  'providers.antigravity.enabled': def(true, s.boolean()),
  'providers.antigravity.path': def<string | null>(null, text()),
  'providers.antigravity.model': def<string | null>(null, text()),
  'providers.antigravity.medium': def<string | null>(null, text()),
  'providers.antigravity.light': def<string | null>(null, text()),
  'quota.switching': def(true, s.boolean()),
  'quota.normal': def(40, s.int(1, 100)),
  'quota.economy': def(20, s.int(1, 100)),
  'quota.protect': def(10, s.int(1, 100)),
  'quota.refreshMinutes': def(5, s.int(1, 120)),
  'memory.enabled': def(true, s.boolean()),
  'memory.summaries': def(true, s.boolean()),
  'memory.suggestions': def<'ask' | 'auto' | 'off'>('ask', s.oneOf('ask', 'auto', 'off')),
  'memory.items': def(8, s.int(0, 40)),
  'index.enabled': def(true, s.boolean()),
  'index.maxFileKb': def(512, s.int(16, 4096)),
  'index.maxFiles': def(8, s.int(1, 40)),
  'index.contextChars': def(60000, s.int(8000, 400000)),
  'permissions.autonomy': def<'controlled' | 'ask'>('controlled', s.oneOf('controlled', 'ask')),
  'permissions.file.delete': def<Verdict>('ask', verdict()),
  'permissions.package.install': def<Verdict>('ask', askOrDeny()),
  'permissions.package.remove': def<Verdict>('ask', askOrDeny()),
  'permissions.command.run': def<Verdict>('ask', askOrDeny()),
  'permissions.git.push': def<Verdict>('ask', askOrDeny()),
  'tasks.parallel': def(3, s.int(1, 6)),
  'tasks.perProvider': def(2, s.int(1, 4)),
  'tasks.timeoutMinutes': def(15, s.int(1, 90)),
  'tasks.fixRounds': def(1, s.int(0, 3)),
  'tasks.goalRounds': def(5, s.int(1, 5)),
  'tasks.commandRounds': def(10, s.int(0, 10)),
  'tasks.crossReview': def(true, s.boolean()),
  'tasks.docs': def(false, s.boolean()),
  'obsidian.enabled': def(false, s.boolean()),
  'obsidian.vault': def<string | null>(null, text()),
  'obsidian.autoWrite': def(false, s.boolean()),
  'obsidian.qmd': def(true, s.boolean()),
  'skills.auto': def<string[]>([], s.array(s.string(400, 1), 40)),
  /** Açık MCP sunucuları. Tanımın kendisi burada durmaz, yalnız kimliği ve özeti. */
  'mcp.servers': def<Record<string, { mode: 'ask' | 'read'; hash: string }>>({}, byName(s.object({ mode: s.oneOf('ask', 'read'), hash: s.string(64, 1) }))),
  /** Claude hesabından açılan bağlantılar. */
  'mcp.connectors': def<Record<string, { mode: 'ask' | 'read'; url: string }>>({}, byName(s.object({ mode: s.oneOf('ask', 'read'), url: s.string(2000, 1) }))),
  'terminal.shell': def('powershell.exe', s.oneOf('powershell.exe', 'pwsh.exe', 'cmd.exe') as Schema<string>),
  'terminal.fontSize': def(13, s.int(9, 28)),
  'editor.fontSize': def(13, s.int(9, 28)),
  'editor.wordWrap': def(false, s.boolean()),
  'shortcuts': def<Record<string, string>>({}, {
    parse(value, path = '') {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`Geçersiz girdi: ${path}`)
      const entries = Object.entries(value)
      if (entries.length > 60 || entries.some(([k, v]) => k.length > 60 || typeof v !== 'string' || v.length > 40)) throw new Error('Geçersiz kısayol')
      return value as Record<string, string>
    }
  }),
  'notifications.finish': def(true, s.boolean()),
  'notifications.approval': def(true, s.boolean()),
  'storage.checkpointDays': def(30, s.int(1, 365)),
  'storage.backups': def(7, s.int(1, 60)),
  'ui.lastProject': def<string | null>(null, text()),
  'ui.imported': def(false, s.boolean())
}

export type SettingKey = keyof typeof settingDefs
export type Settings = { [K in SettingKey]: (typeof settingDefs)[K]['value'] }

export const providerNames: Record<ProviderId, string> = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' }
export const providerIds: ProviderId[] = ['claude', 'codex', 'antigravity']

export const actionNames: Record<ActionKind, string> = {
  'file.create': 'Dosya oluşturma',
  'file.modify': 'Dosya düzenleme',
  'file.delete': 'Dosya silme',
  'package.install': 'Paket yükleme',
  'package.remove': 'Paket kaldırma',
  'command.run': 'Komut çalıştırma',
  'git.commit': 'Commit',
  'git.push': 'Git push',
  'obsidian.write': 'Obsidian kaydı',
  'mcp.call': 'MCP çağrısı'
}
