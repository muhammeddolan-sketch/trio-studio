import { homedir } from 'node:os'
import path from 'node:path'
import type { Writable } from 'node:stream'
import type { QuotaRow, ToolAction, Usage } from '../../shared/types/domain.ts'
import { clip } from '../../shared/text.ts'
import { toDefinitions } from '../mcp/definition.ts'
import { resolveInside } from '../projects/safety.ts'
import { bridged, jsonLines, readJson, relativeTo, runDecoded, runProcess } from './process.ts'
import type { Adapter, Bridge, Decoder, Dialog, RunEvent, ToolHints } from './types.ts'

const actions: Record<string, ToolAction> = { Read: 'read', Glob: 'search', Grep: 'search', Edit: 'edit', Write: 'create' }
/** Hesap bağlantısının araçları: "mcp__claude_ai_Google_Drive__search_files". */
const linkedTool = /^mcp__claude_ai_(.+?)__(.+)$/

export function claudeDecoder(cwd: string, emit: (event: RunEvent) => void): Decoder {
  const parts: string[] = []
  let live = ''
  let final: string | null = null
  let error: string | null = null
  let model: string | null = null
  let usage: Usage | null = null
  const tools = new Map<string, { action: ToolAction; target: string }>()
  const text = () => emit({ type: 'text', text: [...parts, live].filter(Boolean).join('\n\n') })
  return {
    push(x) {
      if (x.parent_tool_use_id) return
      if (x.type === 'system' && x.subtype === 'init') {
        model = x.model ?? null
        emit({ type: 'ready', model })
      } else if (x.type === 'stream_event') {
        const delta = x.event?.delta
        if (delta?.type === 'text_delta') { live += delta.text; text() }
      } else if (x.type === 'assistant') {
        for (const block of x.message?.content ?? []) {
          if (block.type === 'text' && block.text) { parts.push(block.text); live = ''; text() }
          const linked = block.type === 'tool_use' && linkedTool.exec(block.name)
          // MCP çağrısını onayıyla birlikte geçit yazar; burada ikinci kez yazılmaz. Hesap bağlantısı geçide uğramaz.
          if (linked || block.type === 'tool_use' && !block.name.startsWith('mcp__') && block.name !== 'ToolSearch') {
            const tool = linked ? { action: 'mcp' as const, target: clip(`${linked[1]!.replaceAll('_', ' ')}: ${linked[2]} ${JSON.stringify(block.input)}`, 300) } : {
              action: actions[block.name] ?? 'other',
              target: relativeTo(cwd, block.input?.file_path) || String(block.input?.pattern ?? block.name)
            }
            tools.set(block.id, tool)
            emit({ type: 'tool', id: block.id, ...tool, status: 'started' })
          }
        }
      } else if (x.type === 'user') {
        for (const block of Array.isArray(x.message?.content) ? x.message.content : []) {
          const tool = tools.get(block.tool_use_id)
          if (!tool) continue
          const denied = block.is_error && /outside|permission|denied|restricted|izin vermedi/i.test(JSON.stringify(block.content ?? ''))
          emit({ type: 'tool', id: block.tool_use_id, ...tool, status: denied ? 'denied' : block.is_error ? 'failed' : 'done' })
        }
      } else if (x.type === 'rate_limit_event') {
        const windows = x.rate_limit_info?.unifiedWindows ?? {}
        const row = (key: string, label: string, window: QuotaRow['window']): QuotaRow[] =>
          Number.isFinite(windows[key]?.utilization) ? [{
            group: '', label, window, left: Math.max(0, Math.round(1000 - windows[key].utilization * 1000) / 10),
            resetAt: windows[key].resetsAt ? windows[key].resetsAt * 1000 : null
          }] : []
        const rows = [...row('five_hour', '5 saat', '5h'), ...row('seven_day', 'Haftalık', 'week')]
        if (rows.length) emit({ type: 'quota', rows })
      } else if (x.type === 'result') {
        const u = x.usage
        if (u) usage = { input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), cached: u.cache_read_input_tokens ?? 0, output: u.output_tokens ?? 0 }
        if (x.is_error || x.subtype !== 'success') error = String(x.result || x.errors?.join?.(' ') || x.subtype || 'Bilinmeyen hata')
        else final = String(x.result ?? '')
      }
    },
    finish: () => ({ text: final || parts.at(-1) || live, error, usage, model })
  }
}

/** Modele gitmez, kota harcamaz: bağlantıları ve araçlarını araç kendisi bildirir. */
const askStatus = JSON.stringify({ type: 'control_request', request_id: 'durum', request: { subtype: 'mcp_status' } }) + '\n'
/** Yalnız bu adreslere bağlanılır: kullanıcının, eklentilerin ve projenin tanımladığı öbür sunucular kapalı kalır. */
const onlyServers = (urls: string[]) => ['--settings', JSON.stringify({ allowedMcpServers: urls.map(serverUrl => ({ serverUrl })) })]
/** Yoksa araç, bağlantılar hazır olmadan başlar ve onları görmez. */
const settled = { MCP_CONNECTION_NONBLOCKING: 'false' }
const hintsOf = (annotations: any): ToolHints => ({ readOnlyHint: annotations?.readOnly, destructiveHint: annotations?.destructive })

/** Araç, hesap bağlantısını her kullanışında önce buraya sorar. Başka hiçbir soruya izin verilmez. */
function guarded(inner: Decoder, bridge: Bridge, emit: (event: RunEvent) => void): Dialog {
  const hints = new Map<string, ToolHints>()
  const refusal = async ({ tool_name, mcp_server, input }: any) => {
    const link = mcp_server?.source === 'claudeai' && bridge.connectors.find(c => `claude.ai ${c.name}` === mcp_server.name)
    const tool = linkedTool.exec(tool_name)?.[2]
    return link && tool ? bridge.allow(link.name, tool, hints.get(`${mcp_server.name} ${tool}`) ?? {}, input) : 'Permission denied.'
  }
  const answer = async (id: string, request: any, stdin: Writable) => {
    const reply = (response: object) => stdin.write(JSON.stringify({ type: 'control_response', response: { request_id: id, ...response } }) + '\n')
    if (request.subtype !== 'can_use_tool') { reply({ subtype: 'error', error: 'Not supported.' }); return }
    const message = await refusal(request)
    reply({ subtype: 'success', response: message ? { behavior: 'deny', message } : { behavior: 'allow' } })
  }
  return {
    ...inner,
    push(x, stdin) {
      if (x.type === 'control_request') void answer(x.request_id, x.request, stdin)
      else if (x.type === 'control_response') {
        const servers: any[] = x.response?.response?.mcpServers ?? []
        for (const s of servers) for (const t of s.tools ?? []) hints.set(`${s.name} ${t.name}`, hintsOf(t.annotations))
        for (const { name } of bridge.connectors) {
          const status = servers.find(s => s.name === `claude.ai ${name}`)?.status
          if (status !== 'connected') emit({ type: 'warning', text: `${name} bağlanamadı: ${status === 'needs-auth' ? 'Claude hesabında yeniden oturum istiyor.' : 'Claude hesabındaki bağlantıyı denetle.'}` })
        }
      } else {
        inner.push(x)
        if (x.type === 'result') stdin.end()
      }
    }
  }
}

const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')

/** "resets Dec 24, 3am" → zaman damgası. Araç saati yerel saat diliminde yazar. */
export function parseReset(text: string, now = new Date()) {
  const m = text.match(/resets (?:([A-Z][a-z]{2}) (\d{1,2}),? (?:at )?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/)
  if (!m) return null
  const date = new Date(now)
  if (m[1]) date.setMonth(months.indexOf(m[1]), Number(m[2]))
  date.setHours(Number(m[3]) % 12 + (m[5] === 'pm' ? 12 : 0), Number(m[4] ?? 0), 0, 0)
  if (date.getTime() < now.getTime() - 60_000) {
    if (m[1]) date.setFullYear(date.getFullYear() + 1)
    else date.setDate(date.getDate() + 1)
  }
  return date.getTime()
}

export function parseClaudeUsage(text: string, now = new Date()): QuotaRow[] {
  return [...text.matchAll(/^Current (session|week[^:\r\n]*):\s*([\d.]+)% used([^\r\n]*)/gm)].map(m => {
    const session = m[1] === 'session'
    const scope = m[1]!.match(/\(([^)]+)\)/)?.[1]
    return {
      group: '',
      label: session ? '5 saat' : !scope || scope === 'all models' ? 'Haftalık' : `Haftalık · ${scope}`,
      window: session ? '5h' : 'week',
      left: Math.max(0, 100 - Number(m[2])),
      resetAt: parseReset(m[3]!, now)
    }
  })
}

export const claude: Adapter = {
  id: 'claude',
  files: true,
  defaultPath: () => path.join(homedir(), '.local/bin/claude.exe'),
  run(command, req, emit) {
    const tools = { none: '', read: 'Read,Glob,Grep', write: 'Read,Glob,Grep,Edit,Write' }[req.images.length && req.access === 'none' ? 'read' : req.access]
    const { servers = [], connectors = [] } = req.mcp ?? {}
    const linked = connectors.length > 0
    // Süre yazılmazsa Claude, onay beklerken 5 dakikada çağrıyı bırakıyor.
    const config = servers.map(s => [s.name, { type: 'http', url: s.url, headers: { Authorization: 'Bearer ${TRIO_MCP}' }, timeout: 86_400_000 }])
    const args = [
      '-p', '--restricted', '--no-session-persistence', '--disable-slash-commands',
      // Hesap bağlantıları "strict" ile hiç yüklenmez; onun yerini adres listesi tutar ve izni Trio verir.
      ...(linked ? [...onlyServers([...connectors, ...servers].map(s => s.url)), '--input-format', 'stream-json', '--permission-prompt-tool', 'stdio'] : ['--strict-mcp-config']),
      ...(servers.length ? ['--mcp-config', JSON.stringify({ mcpServers: Object.fromEntries(config) }), '--allowedTools', servers.map(s => `mcp__${s.name}`).join(',')] : []),
      '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--permission-prompts', linked ? 'host' : 'none', '--permission-mode', req.access === 'write' ? 'acceptEdits' : linked ? 'default' : 'dontAsk',
      // ToolSearch olmadan bütün MCP araçlarının tanımı her isteğe eklenir: yalnız Gmail 30 bin token.
      ...(req.model ? ['--model', req.model] : []), ...(req.effort ? ['--effort', req.effort] : []), '--tools', [tools, (linked || servers.length) && 'ToolSearch'].filter(Boolean).join(',')
    ]
    const { env, paused } = bridged(req)
    const decoder = claudeDecoder(req.cwd, emit)
    const options = { cwd: req.cwd, signal: req.signal, timeoutMs: req.timeoutMs, paused }
    if (!linked) return runDecoded(command, args, { ...options, env, input: req.prompt }, decoder)
    const input = askStatus + JSON.stringify({ type: 'user', message: { role: 'user', content: req.prompt } }) + '\n'
    return runDecoded(command, args, { ...options, env: { ...env, ...settled }, input, keepOpen: true }, guarded(decoder, req.mcp!, emit))
  },
  async quota(command) {
    const { stdout } = await runProcess(command, ['-p', '/usage', '--restricted', '--strict-mcp-config', '--no-session-persistence', '--tools', ''], { timeoutMs: 30_000 })
    return parseClaudeUsage(stdout)
  },
  models: async () => [
    { id: 'fable', name: 'Fable' }, { id: 'opus', name: 'Opus' }, { id: 'sonnet', name: 'Sonnet' }, { id: 'haiku', name: 'Haiku' }
  ],
  async plugins(command) {
    const { stdout } = await runProcess(command, ['plugin', 'list', '--json'], { timeoutMs: 30_000 })
    return (JSON.parse(stdout) as any[]).filter(p => p.enabled && p.installPath).map(p => ({ name: String(p.id).replace(/@.*/, ''), dir: String(p.installPath) }))
  },
  async connectors(command) {
    let servers: any[] = []
    await runProcess(command, ['-p', '--restricted', '--no-session-persistence', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--tools', '', ...onlyServers(['https://*'])], {
      timeoutMs: 60_000, env: settled, keepOpen: true, input: askStatus,
      onLine: jsonLines((x, stdin) => {
        if (x.type !== 'control_response') return
        servers = x.response.response?.mcpServers ?? []
        stdin.end()
      })
    })
    return servers.filter(s => s.source === 'claudeai').map(s => {
      // Yalnız arayüzü olan uygulamalar için duran araçlar modele sunulmaz.
      const tools = (s.tools ?? []).filter((t: any) => t._meta?.ui?.visibility?.includes('model') ?? true)
      return {
        name: s.name.replace(/^claude\.ai /, ''), url: s.config.url, ready: s.status === 'connected',
        tools: tools.length, reads: tools.filter((t: any) => t.annotations?.readOnly).length
      }
    })
  },
  async servers(_command, home, project, plugins) {
    const config = readJson(path.join(home, '.claude.json'))
    const local = Object.entries<any>(config.projects ?? {}).find(([dir]) => project && path.resolve(dir).toLowerCase() === project.toLowerCase())?.[1]
    const shared = project ? readJson(resolveInside(project, '.mcp.json')) : {}
    const bundled = plugins.flatMap(({ name, dir }) => {
      const sources = ['.mcp.json', readJson(path.join(dir, '.claude-plugin/plugin.json')).mcpServers ?? []].flat().map(x => (typeof x === 'string' ? readJson(path.join(dir, x)) : x))
      const text = JSON.stringify(Object.assign({}, ...sources.map(x => x.mcpServers ?? x)))
      return toDefinitions(JSON.parse(text.replaceAll('${CLAUDE_PLUGIN_ROOT}', JSON.stringify(dir).slice(1, -1)))).map(s => ({ ...s, name: `${name}:${s.name}` }))
    })
    return [...toDefinitions(config.mcpServers), ...toDefinitions(local?.mcpServers, true), ...toDefinitions(shared.mcpServers, true), ...bundled]
  }
}
