import { createHash } from 'node:crypto'

/** Bir aracın kendi ayarında duran MCP sunucusu. Trio tanımı her seferinde oradan okur, veritabanına kopyalamaz. */
export interface ServerDefinition {
  name: string
  /** Yalnız açık projede geçerli. */
  project: boolean
  command: string | null
  args: string[]
  cwd: string | null
  env: Record<string, string>
  url: string | null
  headers: Record<string, string>
  sse: boolean
  /** Kullanıcının aracın ayarında kapattığı araçlar burada da kapalıdır. */
  only: string[] | null
  except: string[]
}

const list = (value: unknown) => (Array.isArray(value) ? value.map(String) : [])
const strings = (value: unknown) => Object.fromEntries(Object.entries(value ?? {}).map(([k, v]) => [k, String(v)]))
const fromEnv = (name: unknown) => `\${${name}}`

/** Claude, Codex ve Antigravity aynı bilgiyi farklı alan adlarıyla yazar; üçünü de okur. */
export const toDefinitions = (servers: unknown, project = false): ServerDefinition[] =>
  Object.entries<any>(servers ?? {}).filter(([, x]) => x?.command || x?.url || x?.serverUrl).map(([name, x]) => {
    const url = x.command ? null : String(x.url ?? x.serverUrl)
    return {
      name, project, command: x.command ? String(x.command) : null, args: list(x.args), cwd: x.cwd ? String(x.cwd) : null,
      env: { ...strings(x.env), ...Object.fromEntries((x.env_vars ?? []).map((v: any) => [v.name ?? v, fromEnv(v.name ?? v)])) },
      url,
      headers: {
        ...strings(x.headers ?? x.http_headers), ...Object.fromEntries(Object.entries(x.env_http_headers ?? {}).map(([k, v]) => [k, fromEnv(v)])),
        ...(x.bearer_token_env_var ? { Authorization: `Bearer ${fromEnv(x.bearer_token_env_var)}` } : {})
      },
      sse: x.type === 'sse' || /\/sse\/?$/.test(url ?? ''),
      only: x.enabled_tools ? list(x.enabled_tools) : null, except: list(x.disabled_tools ?? x.disabledTools)
    }
  })

/** "${AD}" ve "${AD:-varsayılan}" ancak bağlanırken ortamdan dolar. */
export const expand = (text: string) => text.replace(/\$\{(\w+)(?::-([^}]*))?\}/g, (_, name, fallback) => process.env[name] ?? fallback ?? '')
export const expandAll = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, expand(v)]))

/** Tanımın özeti. Kullanıcı açtıktan sonra dosyada bir şey değişirse sunucu kendiliğinden çalışmaz. */
export const fingerprint = (d: ServerDefinition) =>
  createHash('sha256').update(JSON.stringify([d.command, d.args, d.cwd, d.env, d.url, d.headers])).digest('hex').slice(0, 32)

/** Ekranda gösterilen komut veya adres. Anahtara benzeyen parçalar örtülür. */
export const summarize = (d: ServerDefinition) => (d.command ? [d.command, ...d.args].join(' ') : d.url!.replace(/\?.*$/, ''))
  .replace(/((?:key|token|secret|passw(?:or)?d|authorization)["']?[=:\s]+(?:(?:bearer|basic)\s+)?)\S+/gi, '$1•••')
  .replace(/(:\/\/[^\s/:@]*:)[^\s@]+@/g, '$1•••@')
  .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{32,}/gi, '•••')
