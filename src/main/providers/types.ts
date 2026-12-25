import type { Writable } from 'node:stream'
import type { Effort, McpConnector, ModelInfo, ProviderId, QuotaRow, ToolAction, Usage } from '../../shared/types/domain.ts'
import type { ServerDefinition } from '../mcp/definition.ts'

export type Access = 'none' | 'read' | 'write'

/** Sunucunun araç için bildirdikleri. */
export interface ToolHints { readOnlyHint?: boolean; destructiveHint?: boolean }

/** Aracın MCP sunucularına giden tek yolu: her çağrı Trio'nun geçidinden ve izin kapısından geçer. */
export interface Bridge {
  servers: { name: string; url: string; tools: { name: string; description: string; schema: unknown }[] }[]
  /** Claude hesabından açılan bağlantılar. Çağrıyı araç kendi yapar, önce `allow` ile sorar. */
  connectors: { name: string; url: string }[]
  /** İzin varsa null, yoksa modele dönecek yanıt. */
  allow: (connector: string, tool: string, hints: ToolHints, args: Record<string, unknown>) => Promise<string | null>
  /** Yalnız bu adım için üretilir; araca ortam değişkeniyle verilir. */
  token: string
  /** Kullanıcı kararı bekleniyor; bu süre adımın süresinden sayılmaz. */
  waiting: () => boolean
  failed: string[]
  close: () => void
}

export interface RunRequest {
  prompt: string
  cwd: string
  access: Access
  model: string | null
  effort: Effort | null
  images: string[]
  signal: AbortSignal
  timeoutMs: number
  mcp?: Bridge | null
}

export type RunEvent =
  | { type: 'ready'; model: string | null }
  | { type: 'text'; text: string }
  | { type: 'tool'; id: string; action: ToolAction; target: string; status: 'started' | 'done' | 'failed' | 'denied' }
  | { type: 'quota'; rows: QuotaRow[] }
  | { type: 'warning'; text: string }

export interface RunResult {
  text: string
  usage: Usage | null
  model: string | null
}

export type ErrorCode = 'missing' | 'auth' | 'quota' | 'network' | 'offline' | 'timeout' | 'cancelled' | 'output' | 'unknown'

export class ProviderError extends Error {
  readonly code: ErrorCode
  constructor(code: ErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export interface Command {
  file: string
  prefix: string[]
  /** Ortamdaki API anahtarları araca geçsin mi? Kullanıcı ayarıdır. */
  apiKeys?: boolean
}

/** Aracın eklentisi. Yalnız skill'leri ve MCP sunucuları okunur; kancaları, komutları ve ajanları Trio'da çalışmaz. */
export interface Plugin { name: string; dir: string }

export interface Adapter {
  readonly id: ProviderId
  /** Araç, yalıtılmış kopyadaki dosyaları kendisi okuyup yazabiliyor mu? */
  readonly files: boolean
  defaultPath(): string
  run(command: Command, request: RunRequest, emit: (event: RunEvent) => void): Promise<RunResult>
  quota(command: Command): Promise<QuotaRow[]>
  models(command: Command): Promise<ModelInfo[]>
  /** Kullanıcının bu araçta açık tuttuğu eklentiler. */
  plugins?(command: Command): Promise<Plugin[]>
  /** Kullanıcının bu araçtaki hesabına bağladığı hizmetler. */
  connectors?(command: Command): Promise<McpConnector[]>
  /** Kullanıcının bu araçta tanımladığı MCP sunucuları. */
  servers(command: Command | null, home: string, project: string | null, plugins: Plugin[]): Promise<ServerDefinition[]>
}

export interface Decoder {
  push(event: any): void
  finish(): RunResult & { error: string | null }
}
/** Çalışırken araca yanıt da yazabilen çözücü. */
export interface Dialog extends Omit<Decoder, 'push'> { push(event: any, stdin: Writable): void }
