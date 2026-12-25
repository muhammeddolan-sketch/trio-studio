import fs from 'node:fs'
import path from 'node:path'
import type { QuotaRow, Usage } from '../../shared/types/domain.ts'
import { effortSuffix } from '../../shared/models.ts'
import { toDefinitions } from '../mcp/definition.ts'
import { bridged, readJson, runDecoded, runProcess } from './process.ts'
import type { Adapter, Decoder, RunEvent } from './types.ts'

/**
 * agy çalışma klasörüne hapsedilemiyor (2026-12-23 denemesi: klasöre bağlı izinle bile dışarıyı okudu ve yazdı).
 * Ret kuralları kesin işlediği için bütün araçları kapatılır; dosyalar metin protokolüyle gidip gelir.
 */
export const lockedSettings = {
  allowNonWorkspaceAccess: false,
  toolPermission: 'strict',
  permissions: { allow: [], ask: [], deny: ['read_file(*)', 'write_file(*)', 'command(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)'] }
}

/** "strict" MCP çağrısını kurala bakmadan reddediyor. "request-review"da yalnız adı yazılan sunucular açılır, dosya ve komut kapalı kalır (2026-12-24 ölçümü). */
export const bridgedSettings = (servers: string[]) => ({
  ...lockedSettings, toolPermission: 'request-review',
  permissions: { ...lockedSettings.permissions, allow: servers.map(name => `mcp(${name}/*)`), deny: lockedSettings.permissions.deny.filter(rule => rule !== 'mcp(*)') }
})

export function antigravityDecoder(emit: (event: RunEvent) => void): Decoder {
  const texts = new Map<number, string>()
  let final: string | null = null
  let error: string | null = null
  let usage: Usage | null = null
  let model: string | null = null
  return {
    push(x) {
      const step = x.step_update
      if (x.event === 'init') {
        model = x.init?.model ?? null
        emit({ type: 'ready', model })
      } else if (step?.tool_name === 'call_mcp_tool') {
        // Çağrıyı onayıyla birlikte geçit yazar.
      } else if (step?.step_type === 'tool') {
        const target = String(step.tool_info?.parameters?.Path ?? step.tool_name ?? '')
        emit({
          type: 'tool', id: `s${step.step_index}`, action: 'other', target: `${step.tool_name} ${path.basename(target)}`.trim(),
          status: step.state === 'ERROR' ? 'denied' : step.state === 'DONE' ? 'done' : 'started'
        })
      } else if (step?.text_delta) {
        texts.set(step.step_index, (texts.get(step.step_index) ?? '') + step.text_delta)
        emit({ type: 'text', text: [...texts.values()].join('\n\n') })
      } else if (x.result) {
        const u = x.result.usage
        if (u) usage = { input: u.input_tokens ?? 0, cached: u.cache_read_tokens ?? 0, output: u.output_tokens ?? 0 }
        if (x.result.status === 'SUCCESS') final = String(x.result.response ?? '')
        else error = String(x.result.error || x.result.status || 'Bilinmeyen hata')
      }
    },
    finish: () => ({ text: final || [...texts.values()].at(-1) || '', error, usage, model })
  }
}

export const parseAntigravityUsage = (json: string): QuotaRow[] =>
  (JSON.parse(json).command.data.groups as any[]).flatMap(group => (group.buckets as any[]).map((bucket): QuotaRow => ({
    group: String(group.name).replace('Gemini Models', 'Gemini').replace('Claude and GPT models', 'Claude ve GPT'),
    label: bucket.window === 'weekly' ? 'Haftalık' : bucket.window === '5h' ? '5 saat' : String(bucket.window),
    window: bucket.window === 'weekly' ? 'week' : bucket.window === '5h' ? '5h' : 'other',
    left: Math.round(1000 * bucket.remaining_fraction) / 10,
    resetAt: bucket.reset_time ? Date.parse(bucket.reset_time) : null
  })))

export const antigravity: Adapter = {
  id: 'antigravity',
  files: false,
  defaultPath: () => path.join(process.env.LOCALAPPDATA ?? '', 'agy/bin/agy.exe'),
  run(command, req, emit) {
    const servers = req.mcp?.servers ?? []
    if (servers.length) {
      // Araç adres dosyasını yalnız açıldığı klasörden okuyor. Burası her adım için açılan boş klasördür, proje değil.
      fs.mkdirSync(path.join(req.cwd, '.agents'), { recursive: true })
      const entries = servers.map(s => [s.name, { serverUrl: s.url, headers: { Authorization: `Bearer ${req.mcp!.token}` }, timeoutSeconds: -1 }])
      fs.writeFileSync(path.join(req.cwd, '.agents/mcp_config.json'), JSON.stringify({ mcpServers: Object.fromEntries(entries) }))
    }
    const args = [
      '--settings', JSON.stringify(servers.length ? bridgedSettings(servers.map(s => s.name)) : lockedSettings), '--sandbox', '--disable-slash-commands',
      '--input-format', 'stream-json', '--output-format', 'stream-json', ...(req.model ? ['--model', req.model] : []),
      ...(req.effort && !effortSuffix.test(req.model ?? '') ? ['--effort', req.effort] : []), '-p', ''
    ]
    const input = JSON.stringify({ event: 'user', message: { role: 'user', content: req.prompt } }) + '\n'
    return runDecoded(command, args, { cwd: req.cwd, input, signal: req.signal, timeoutMs: req.timeoutMs, ...bridged(req) }, antigravityDecoder(emit))
  },
  async quota(command) {
    return parseAntigravityUsage((await runProcess(command, ['usage', '--json'], { timeoutMs: 30_000 })).stdout)
  },
  async models(command) {
    const { stdout } = await runProcess(command, ['models'], { timeoutMs: 40_000 })
    return stdout.split(/\r?\n/).map(line => line.split('\t')).filter(p => p.length === 2)
      .map(([id, name]) => ({ id: id!.trim(), name: name!.trim(), group: /^gemini/.test(id!) ? 'Gemini' : 'Claude ve GPT' }))
  },
  async plugins(command) {
    const { stdout } = await runProcess(command, ['plugin', 'list', '--json'], { timeoutMs: 30_000 })
    return (JSON.parse(stdout) as any[]).filter(p => p.enabled && p.path).map(p => ({ name: String(p.name), dir: String(p.path) }))
  },
  servers: async (_command, home, _project, plugins) => [
    ...toDefinitions(readJson(path.join(home, '.gemini/config/mcp_config.json')).mcpServers),
    // Eklentinin komutu kendi klasöründen çalışır.
    ...plugins.flatMap(p => toDefinitions(readJson(path.join(p.dir, 'mcp_config.json')).mcpServers).map(s => ({ ...s, name: `${p.name}:${s.name}`, cwd: s.command ? s.cwd ?? p.dir : null })))
  ]
}
