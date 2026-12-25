import { randomBytes } from 'node:crypto'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createMcpHandler, Server, type CallToolResult } from '@modelcontextprotocol/server'
import type { Approval, McpCheck, McpConnector, McpServer, Project, ProviderId } from '../../shared/types/domain.ts'
import { providerIds } from '../../shared/constants/settings.ts'
import { clip } from '../../shared/text.ts'
import { newId } from '../database/db.ts'
import { mcpVerdict, type Permissions } from '../permissions/permissions.ts'
import type { Providers } from '../providers/registry.ts'
import { ProviderError, type Bridge, type RunEvent, type ToolHints } from '../providers/types.ts'
import type { SettingsService } from '../services/settings.ts'
import { SignInNeeded, type Accounts } from './accounts.ts'
import { Connections, type Connection } from './connections.ts'
import { fingerprint, summarize } from './definition.ts'

export interface McpDeps {
  settings: SettingsService
  permissions: Permissions
  providers: Providers
  accounts: Accounts
  /** Araçların kendi ayarlarının durduğu kullanıcı klasörü. */
  home: string
}
interface OpenInput {
  project: Project
  currentProject?: () => Project
  provider: ProviderId
  taskId: string
  signal: AbortSignal
  /** Kullanıcının "bu görevde sorma" dediği araçlar. */
  trusted: Set<string>
  /** Bu görevde açılamayan sunucular: her adım aynı sunucuyu yeniden beklemez. */
  broken: Set<string>
  emit: (event: RunEvent) => void
  asked: (approval: Approval) => void
}
interface Target extends Connection { id: string; name: string; mode: 'ask' | 'read' }
interface Session { input: OpenInput; targets: Map<string, Target>; signal: AbortSignal; waiting: number }
interface Call { session: Session; target: Target; signal: AbortSignal }

const day = 24 * 3_600_000
const maxShown = 20_000
const refuse = (text: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text }] })

/**
 * Araçlar MCP sunucularına doğrudan bağlanmaz: yalnız bu geçidi görür. Her çağrı izin kapısından geçer ve göreve yazılır.
 * Geçit yalnız bu bilgisayardan, o adım için üretilen tek kullanımlık anahtarla açılır.
 */
export class Mcp {
  readonly #d: McpDeps
  readonly #connections: Connections
  readonly #sessions = new Map<string, Session>()
  #connectors: McpConnector[] = []
  #server: http.Server | null = null
  #port: Promise<number> | null = null

  constructor(deps: McpDeps) {
    this.#d = deps
    this.#connections = new Connections(deps.accounts)
  }

  // ── Tanımlar ────────────────────────────────────────────────

  async #definitions(project: Project | null, sources: ProviderId[] = providerIds) {
    const found = await Promise.all(sources.map(async source => (await this.#d.providers.servers(source, this.#d.home, project?.path ?? null).catch(() => []))
      .map(server => ({ id: [source, ...(server.project ? [project!.id] : []), server.name].join(':'), source, server, hash: fingerprint(server) }))))
    // Aynı sunucu birden çok araçta tanımlıysa bir kez sayılır.
    const seen = new Set<string>()
    return found.flat().filter(d => ![d.id, d.hash].some(k => seen.has(k)) && seen.add(d.id) && seen.add(d.hash))
  }
  async #find(project: Project | null, id: string) {
    const found = (await this.#definitions(project, [id.split(':')[0] as ProviderId])).find(d => d.id === id)
    if (!found) throw new Error('Bu MCP sunucusu artık tanımlı değil.')
    return found
  }

  async list(project: Project | null): Promise<McpServer[]> {
    const saved = this.#d.settings.get('mcp.servers')
    return (await this.#definitions(project)).map(({ id, source, server, hash }) => {
      const changed = !!saved[id] && saved[id].hash !== hash
      return { id, source, name: server.name, project: server.project, target: summarize(server), mode: changed ? 'off' : saved[id]?.mode ?? 'off', changed }
    })
  }

  async setMode(project: Project | null, id: string, mode: McpServer['mode']) {
    const entry = mode === 'off' ? null : { mode, hash: (await this.#find(project, id)).hash }
    const { [id]: _, ...rest } = this.#d.settings.get('mcp.servers')
    this.#d.settings.set('mcp.servers', entry ? { ...rest, [id]: entry } : rest)
  }

  /** Kapalı sunucu denemek için bile çalıştırılmaz. */
  async #enabled(project: Project | null, id: string) {
    const found = await this.#find(project, id)
    if (this.#d.settings.get('mcp.servers')[id]?.hash !== found.hash) throw new Error('Önce sunucuyu aç.')
    return found
  }

  /** Açık sunucuya bağlanıp ne sunduğuna bakar. */
  async check(project: Project | null, id: string): Promise<McpCheck> {
    const { server, hash } = await this.#enabled(project, id)
    const nothing = { tools: 0, reads: 0, tokens: 0 }
    try {
      const { tools, release } = await this.#connections.acquire(server, server.cwd ?? project?.path ?? this.#d.home)
      release()
      const reads = tools.filter(t => t.annotations?.readOnlyHint).length
      return { error: null, signIn: false, signedIn: this.#d.accounts.has(hash), tools: tools.length, reads, tokens: Math.round(JSON.stringify(tools).length / 4) }
    } catch (error) { return { error: (error as Error).message, signIn: error instanceof SignInNeeded, signedIn: this.#d.accounts.has(hash), ...nothing } }
  }

  /** Kullanıcı ayardaki düğmeye basınca tarayıcıda oturum açtırır. */
  async login(project: Project | null, id: string, open: (url: string) => void) { return this.#connections.login((await this.#enabled(project, id)).server, open) }
  async logout(project: Project | null, id: string) { this.#d.accounts.forget((await this.#find(project, id)).hash) }

  // ── Claude hesabındaki bağlantılar ──────────────────────────

  async connectors() { return (this.#connectors = await this.#d.providers.connectors()) }

  setConnector(name: string, mode: McpServer['mode']) {
    const { [name]: _, ...rest } = this.#d.settings.get('mcp.connectors')
    const url = this.#connectors.find(c => c.name === name)?.url
    if (mode !== 'off' && !url) throw new Error('Bu bağlantı Claude hesabında bulunamadı.')
    this.#d.settings.set('mcp.connectors', mode === 'off' ? rest : { ...rest, [name]: { mode, url: url! } })
  }

  // ── Adım başına oturum ──────────────────────────────────────

  /** Açık sunuculara bağlanır ve aracın göreceği adresleri verir. Bağlanamayan sunucu görevi durdurmaz. */
  async open(input: OpenInput): Promise<Bridge | null> {
    const saved = this.#d.settings.get('mcp.servers')
    const sources = providerIds.filter(p => Object.keys(saved).some(id => id.startsWith(p + ':')))
    const connectors = input.provider === 'claude' ? this.#d.settings.get('mcp.connectors') : {}
    if (!sources.length && !Object.keys(connectors).length) return null
    const known = (await this.#definitions(input.project, sources)).filter(d => saved[d.id] && !input.broken.has(d.id))
    const ended = new AbortController()
    const targets: Session['targets'] = new Map()
    const failed: string[] = []
    const fail = (id: string, text: string) => { if (!input.broken.has(id)) failed.push(text); input.broken.add(id) }
    const names = new Set<string>()
    const work = known.map(async ({ id, server, hash }) => {
      if (saved[id]!.hash !== hash) { fail(id, `${server.name} kullanılmadı: tanımı değişmiş. Ayarlar, MCP sunucuları sayfasından yeniden aç.`); return }
      // Araç adları "mcp__sunucu__araç" biçiminde kurulur; çift ve uçtaki alt çizgi adı bozar.
      const base = server.name.replace(/[^a-z\d-]+/gi, '_').slice(0, 32).replace(/^_|_$/g, '') || 'mcp'
      let slug = base
      for (let n = 2; names.has(slug); n++) slug = `${base}-${n}`
      names.add(slug)
      try {
        const connection = await this.#connections.acquire(server, server.cwd ?? input.project.path)
        if (ended.signal.aborted) connection.release()
        else targets.set(slug, { ...connection, id, name: server.name, mode: saved[id]!.mode })
      } catch (error) { fail(id, `${server.name} bağlanamadı: ${(error as Error).message}`) }
    })
    const cancelled = new Promise<never>((_, reject) => {
      const stop = () => { ended.abort(); reject(new ProviderError('cancelled', 'İptal edildi.')) }
      if (input.signal.aborted) stop()
      else input.signal.addEventListener('abort', stop, { once: true, signal: ended.signal })
    })
    cancelled.catch(() => {})
    const token = randomBytes(32).toString('hex')
    const close = () => {
      ended.abort()
      this.#sessions.delete(token)
      for (const target of targets.values()) target.release()
      targets.clear()
    }
    try { await Promise.race([Promise.all(work), cancelled]) } catch (error) { close(); throw error }
    const session: Session = { input, targets, signal: AbortSignal.any([input.signal, ended.signal]), waiting: 0 }
    this.#sessions.set(token, session)
    const port = await this.#listen()
    return {
      token, failed, close, waiting: () => session.waiting > 0,
      connectors: Object.entries(connectors).map(([name, { url }]) => ({ name, url })),
      allow: (name, tool, hints, args) => this.#refusal(session, { id: `hesap:${name}`, name, mode: connectors[name]!.mode }, tool, hints, args, session.signal),
      servers: [...targets].map(([name, t]) => ({
        name, url: `http://127.0.0.1:${port}/${name}`,
        tools: t.tools.map(tool => ({ name: tool.name, description: tool.description ?? tool.title ?? '', schema: tool.inputSchema }))
      }))
    }
  }

  async #call({ session, target, signal }: Call, name: string, args: Record<string, unknown>): Promise<CallToolResult> {
    const { input } = session
    const tool = target.tools.find(t => t.name === name)
    if (!tool) return refuse(`"${name}" adlı araç yok.`)
    const event = { type: 'tool', id: newId(), action: 'mcp', target: clip(`${target.name}: ${name} ${JSON.stringify(args)}`, 300) } as const
    input.emit({ ...event, status: 'started' })
    const refusal = await this.#refusal(session, target, name, tool.annotations ?? {}, args, signal)
    if (refusal) {
      input.emit({ ...event, status: 'denied' })
      return refuse(refusal)
    }
    try {
      const result = await target.client.callTool({ name, arguments: args }, { signal, timeout: day }) as CallToolResult
      input.emit({ ...event, status: result.isError ? 'failed' : 'done' })
      return result
    } catch (error) {
      input.emit({ ...event, status: 'failed' })
      return refuse((error as Error).message)
    }
  }

  /** İzin kapısı: izin varsa null, yoksa modele dönecek yanıt. */
  async #refusal(session: Session, target: Pick<Target, 'id' | 'name' | 'mode'>, tool: string, hints: ToolHints, args: Record<string, unknown>, signal: AbortSignal) {
    const { input } = session
    const key = `${target.id} ${tool}`
    const verdict = () => this.#d.permissions.verdict(input.currentProject?.() ?? input.project, 'mcp.call')
    const policy = verdict()
    if (policy === 'deny') return 'Proje izinleri MCP çağrısını engelliyor.'
    if (policy === 'allow' || input.trusted.has(key) || mcpVerdict(target.mode, hints.readOnlyHint && !hints.destructiveHint) === 'allow') return null
    const shown = JSON.stringify(args, null, 2)
    const { approval, answer } = this.#d.permissions.ask({
      projectId: input.project.id, taskId: input.taskId, action: 'mcp.call', title: `${target.name}: ${tool}`,
      details: [shown.length > maxShown ? `${shown.slice(0, maxShown)}\n… ${shown.length - maxShown} karakter daha var` : shown], risk: hints.destructiveHint ? 'high' : 'normal'
    }, signal)
    input.asked(approval)
    session.waiting++
    const { approved, always } = await answer
    session.waiting--
    if (verdict() === 'deny') return 'Proje izinleri MCP çağrısını engelliyor.'
    if (always) input.trusted.add(key)
    return approved ? null : 'Kullanıcı bu çağrıya izin vermedi. Aynı çağrıyı yineleme; onsuz devam et veya neyin eksik kaldığını söyle.'
  }

  // ── Geçit ───────────────────────────────────────────────────

  #handler = createMcpHandler(({ authInfo }) => {
    const call = authInfo!.extra as unknown as Call
    const { client, tools, name } = call.target
    const server = new Server({ name, version: '1.0.0' }, { capabilities: { tools: {} }, instructions: client.getInstructions() })
    server.setRequestHandler('tools/list', () => ({ tools }))
    server.setRequestHandler('tools/call', ({ params }) => this.#call(call, params.name, params.arguments ?? {}))
    return server
  }, { responseMode: 'sse' })

  #listen() {
    return this.#port ??= new Promise((resolve, reject) => {
      const server = this.#server = http.createServer((req, res) => { void this.#serve(req, res).catch(() => res.destroy()) })
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { server.unref(); resolve((server.address() as AddressInfo).port) })
    })
  }

  async #serve(req: http.IncomingMessage, res: http.ServerResponse) {
    const session = this.#sessions.get(req.headers.authorization?.replace(/^Bearer /, '') ?? '')
    const target = session?.targets.get(req.url?.slice(1) ?? '')
    // Tarayıcıda açık bir sayfa da bu adrese istek atabilir: kaynağını bildiren veya başka adla gelen istek alınmaz.
    if (!session || !target || req.headers.origin || req.headers.host !== `127.0.0.1:${await this.#port}`) { res.writeHead(403).end(); return }
    const gone = new AbortController()
    res.on('close', () => gone.abort())
    const signal = AbortSignal.any([session.signal, gone.signal])
    const headers = Object.entries(req.headers).filter((h): h is [string, string] => typeof h[1] === 'string')
    const init = { method: req.method, headers, signal, ...(req.method === 'POST' ? { body: Readable.toWeb(req), duplex: 'half' } : {}) } as RequestInit
    const response = await this.#handler.fetch(new Request(`http://127.0.0.1${req.url}`, init), { authInfo: { token: '', clientId: 'trio', scopes: [], extra: { session, target, signal } } })
    res.writeHead(response.status, Object.fromEntries(response.headers))
    if (response.body) await pipeline(Readable.fromWeb(response.body as never), res)
    else res.end()
  }

  stop() {
    this.#server?.closeAllConnections()
    this.#server?.close()
    this.#connections.closeAll()
  }
}
