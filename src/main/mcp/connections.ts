import { Client, SSEClientTransport, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { clip, oneLine } from '../../shared/text.ts'
import { cleanEnv, killTree } from '../providers/process.ts'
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

/** Açık MCP bağlantıları. Görevler aynı bağlantıyı paylaşır; kimse kullanmayınca kapanır. */
export class Connections {
  readonly #entries = new Map<string, Entry>()

  async acquire(server: ServerDefinition, cwd: string) {
    const key = `${fingerprint(server)} ${cwd}`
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
    const client = new Client({ name: 'trio-studio', version: '1.0.0' })
    // Sunucu kullanıcının kendi programıdır: kendi aracında açıldığında gördüğü ortamı burada da görür.
    const local = server.command ? new LocalTransport({
      command: expand(server.command), args: server.args.map(expand), cwd, env: { ...cleanEnv(process.env, true), ...expandAll(server.env) } as Record<string, string>, stderr: 'pipe'
    }) : null
    let log = ''
    local?.stderr?.on('data', chunk => { log = (log + chunk).slice(-2000) })
    const open = async () => {
      const Remote = server.sse ? SSEClientTransport : StreamableHTTPClientTransport
      await client.connect(local ?? new Remote(new URL(expand(server.url!)), { requestInit: { headers: expandAll(server.headers) } }), { timeout })
      return client
    }
    const forget = () => { if (this.#entries.get(key) === entry) this.#entries.delete(key) }
    const entry: Entry = {
      users: 0, close: () => { forget(); void client.close().catch(() => {}) },
      ready: open().catch(error => { throw new Error(clip(oneLine(`${(error as Error).message} ${log}`), 400)) })
    }
    client.onclose = forget
    this.#entries.set(key, entry)
    return entry
  }

  closeAll() { for (const entry of [...this.#entries.values()]) entry.close() }
}
