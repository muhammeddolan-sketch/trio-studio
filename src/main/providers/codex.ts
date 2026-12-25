import fs from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import type { QuotaRow, ToolAction, Usage } from '../../shared/types/domain.ts'
import { toDefinitions } from '../mcp/definition.ts'
import { bridged, relativeTo, runDecoded, runProcess } from './process.ts'
import { ProviderError, type Adapter, type Command, type Decoder, type RunEvent } from './types.ts'

const status = { in_progress: 'started', completed: 'done', failed: 'failed', declined: 'denied' } as const

/** "…powershell.exe" -Command 'Get-Content a.js' → Get-Content a.js */
export const innerCommand = (command: string) => {
  const m = command.match(/^"?[^"]*?(?:powershell|pwsh|cmd|bash)(?:\.exe)?"?\s+(?:-NoProfile\s+)?(?:-Command|\/c|-lc|-c)\s+([\s\S]+)$/i)
  return (m?.[1] ?? command).trim().replace(/^(['"])([\s\S]*)\1$/, '$2').replace(/\s+/g, ' ').slice(0, 300)
}

/** Codex hangi modeli kullandığını akışta söylemez; istenen model olduğu gibi yazılır. */
export function codexDecoder(cwd: string, emit: (event: RunEvent) => void, model: string | null = null): Decoder {
  const parts: string[] = []
  let final: string | null = null
  let error: string | null = null
  let usage: Usage | null = null
  return {
    push(x) {
      const item = x.item
      if (x.type === 'thread.started') emit({ type: 'ready', model })
      else if (x.type === 'turn.failed' || x.type === 'error') error = String(x.error?.message ?? x.message ?? 'Bilinmeyen hata')
      else if (x.type === 'turn.completed') {
        error = null
        const u = x.usage
        if (u) usage = { input: (u.input_tokens ?? 0) - (u.cached_input_tokens ?? 0), cached: u.cached_input_tokens ?? 0, output: u.output_tokens ?? 0 }
      } else if (item?.type === 'agent_message' && x.type === 'item.completed') {
        parts.push(item.text)
        if (item.phase !== 'commentary') final = item.text
        emit({ type: 'text', text: parts.join('\n\n') })
      } else if (item?.type === 'command_execution') {
        emit({ type: 'tool', id: item.id, action: 'command', target: innerCommand(item.command ?? ''), status: status[item.status as keyof typeof status] ?? 'started' })
      } else if (item?.type === 'file_change') {
        const kinds: Record<string, ToolAction> = { add: 'create', update: 'edit', delete: 'delete' }
        for (const change of item.changes ?? []) emit({
          type: 'tool', id: `${item.id}:${change.path}`, action: kinds[change.kind] ?? 'edit',
          target: relativeTo(cwd, change.path), status: status[item.status as keyof typeof status] ?? 'started'
        })
      }
    },
    finish: () => ({ text: final ?? parts.at(-1) ?? '', error, usage, model })
  }
}

/**
 * Kullanıcı ayarını, hesap bağlantılarını (Gmail, GitHub…) ve skill listesini kapatır.
 * `--ignore-user-config` tek başına yetmez: hesap bağlantıları ayar dosyasından değil oturumdan gelir (2026-12-24 ölçümü).
 */
export const isolation = ['--ephemeral', '--ignore-user-config', '--ignore-rules', '--disable', 'apps', '-c', 'skills.include_instructions=false']

/** Kullanıcının config.toml dosyasından yalnız iki değeri okur. */
export function readCodexConfig(text: string) {
  const top = text.split(/^\s*\[/m)[0] ?? ''
  const windows = text.split(/^\s*\[windows\]\s*$/m)[1]?.split(/^\s*\[/m)[0] ?? ''
  return {
    model: top.match(/^\s*model\s*=\s*"([^"]+)"/m)?.[1] ?? null,
    sandbox: windows.match(/^\s*sandbox\s*=\s*"([^"]+)"/m)?.[1] ?? null
  }
}
const userConfig = () => {
  try { return readCodexConfig(fs.readFileSync(path.join(process.env.CODEX_HOME ?? path.join(homedir(), '.codex'), 'config.toml'), 'utf8')) }
  catch { return { model: null, sandbox: null } }
}

async function rpc(command: Command, method: string, params: object) {
  let result: any
  const call = (x: object) => JSON.stringify(x)
  const input = [
    call({ id: 1, method: 'initialize', params: { clientInfo: { name: 'trio_studio', title: 'Trio Studio', version: '1.0.0' } } }),
    call({ method: 'initialized' }), call({ id: 2, method, params })
  ].join('\n') + '\n'
  await runProcess(command, ['app-server'], {
    timeoutMs: 25_000, input, keepOpen: true,
    onLine(line, stdin) {
      const x = JSON.parse(line)
      if (x.id !== 2) return
      result = x.result
      stdin.end()
    }
  })
  if (!result) throw new ProviderError('output', 'Codex yanıt vermedi.')
  return result
}

export const parseCodexLimits = (limits: any): QuotaRow[] =>
  [limits?.primary, limits?.secondary].filter(Boolean).map(x => ({
    group: '',
    label: x.windowDurationMins === 10080 ? 'Haftalık' : x.windowDurationMins === 300 ? '5 saat' : `${x.windowDurationMins} dk`,
    window: x.windowDurationMins === 10080 ? 'week' : x.windowDurationMins === 300 ? '5h' : 'other',
    left: Math.max(0, 100 - Number(x.usedPercent)),
    resetAt: x.resetsAt ? x.resetsAt * 1000 : null
  }))

export const codex: Adapter = {
  id: 'codex',
  files: true,
  defaultPath: () => path.join(process.env.LOCALAPPDATA ?? '', 'Programs/OpenAI/Codex/bin/codex.exe'),
  run(command, req, emit) {
    const config = userConfig()
    const model = req.model ?? config.model
    const args = [
      'exec', '--skip-git-repo-check', ...isolation, '--json', '--color', 'never',
      '--sandbox', req.access === 'write' ? 'workspace-write' : 'read-only',
      '-c', `windows.sandbox="${config.sandbox === 'unelevated' ? 'unelevated' : 'elevated'}"`, '-c', 'approval_policy="never"',
      // Onayı Trio'nun geçidi sorar; Codex kendi onayını ararsa çağrı hiç gitmez.
      ...(req.mcp?.servers ?? []).flatMap(s => ['-c', `mcp_servers.${s.name}={url="${s.url}",bearer_token_env_var="TRIO_MCP",default_tools_approval_mode="approve",tool_timeout_sec=86400}`]),
      ...(model ? ['-m', model] : []), ...(req.effort ? ['-c', `model_reasoning_effort="${req.effort}"`] : []), ...req.images.flatMap(image => ['-i', image]), '-'
    ]
    return runDecoded(command, args, { cwd: req.cwd, input: req.prompt, signal: req.signal, timeoutMs: req.timeoutMs, ...bridged(req) }, codexDecoder(req.cwd, emit, model))
  },
  quota: async command => parseCodexLimits((await rpc(command, 'account/rateLimits/read', {})).rateLimits),
  models: async command => ((await rpc(command, 'model/list', {})).data as any[])
    .filter(m => !m.hidden).map(m => ({ id: String(m.id), name: String(m.displayName ?? m.id) })),
  servers: async command => (command ? toDefinitions((await rpc(command, 'config/read', { includeLayers: false })).config?.mcp_servers) : [])
}
