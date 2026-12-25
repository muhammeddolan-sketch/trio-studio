import { SSEClientTransport, StreamableHTTPClientTransport, type AuthProvider, type Client, type OAuthClientProvider } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { clip, oneLine } from '../../shared/text.ts'
import { cleanEnv, killTree } from '../providers/process.ts'
import { newClient, SignInNeeded, type Accounts } from './accounts.ts'
import { expand, expandAll, fingerprint, type ServerDefinition } from './definition.ts'

interface Entry { ready: Promise<Client>; users: number; close: () => void; timer?: NodeJS.Timeout }
export type Connection = Awaited<ReturnType<Connections['acquire']>>

const idleMs = 10 * 60_000
// "npx -y …" ilk açılışta paketi indirir; daha kısa süre sağlam sunucuyu da düşürür.
const timeout = 60_000

/** SDK yalnız doğrudan başlattığı süreci kapatıyor; "cmd /c npx …" ile açılan asıl sunucu arkada kalırdı. */
class LocalTransport extends StdioClientTransport {
  override async close() {
    killTree(this.pid ?? undefined)
    await super.close()
  }
}

const remote = (server: ServerDefinition, authProvider: AuthProvider | OAuthClientProvider) =>
  new (server.sse ? SSEClientTransport : StreamableHTTPClientTransport)(new URL(expand(server.url!)), { requestInit: { headers: expandAll(server.headers) }, authProvider })

/** Açık MCP bağlantıları. Görevler aynı bağlantıyı paylaşır; kimse kullanmayınca kapanır. */
export class Connections {
  readonly #accounts: Accounts
  readonly #entries = new Map<string, Entry>()

  constructor(accounts: Accounts) { this.#accounts = accounts }

  login(server: ServerDefinition, open: (url: string) => void) {
    if (!server.url) throw new Error('Bu sunucu oturum istemiyor.')
    return this.#accounts.login(fingerprint(server), provider => remote(server, provider), open)
  }

  async acquire(server: ServerDefinition, cwd: string) {
    const key = `${fingerprint(server)} ${server.command ? cwd : ''}`
    const entry = this.#entries.get(key) ?? this.#start(key, server, cwd)
    entry.users++
    clearTimeout(entry.timer)
    const release = () => { if (!--entry.users) entry.timer = setTimeout(entry.close, idleMs).unref() }
    try {
      const client = await entry.ready
      // Her seferinde sorulur: sunucu araçlarını sonradan değiştirebilir.
      const { tools } = await client.listTools(undefined, { timeout })
      return { client, release, tools: tools.filter(t => (!server.only || server.only.includes(t.name)) && !server.except.includes(t.name)) }
    } catch (error) {
      entry.close()
      throw error
    }
  }

  #start(key: string, server: ServerDefinition, cwd: string) {
    const client = newClient()
    // Sunucu kullanıcının kendi programıdır: kendi aracında açıldığında gördüğü ortamı burada da görür.
    const local = server.command ? new LocalTransport({
      command: expand(server.command), args: server.args.map(expand), cwd, env: { ...cleanEnv(process.env, true), ...expandAll(server.env) } as Record<string, string>, stderr: 'pipe'
    }) : null
    let log = ''
    local?.stderr?.on('data', chunk => { log = (log + chunk).slice(-2000) })
    const open = async () => {
      await client.connect(local ?? remote(server, this.#accounts.auth(fingerprint(server))), { timeout })
      return client
    }
    const forget = () => { if (this.#entries.get(key) === entry) this.#entries.delete(key) }
    const entry: Entry = {
      users: 0, close: () => { forget(); void client.close().catch(() => {}) },
      ready: open().catch(error => { throw error instanceof SignInNeeded ? error : new Error(clip(oneLine(`${(error as Error).message} ${log}`), 400)) })
    }
    client.onclose = forget
    this.#entries.set(key, entry)
    return entry
  }

  closeAll() { for (const entry of [...this.#entries.values()]) entry.close() }
}
