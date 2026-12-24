import path from 'node:path'
import type { QuotaRow, Usage } from '../../shared/types/domain.ts'
import { runDecoded, runProcess } from './process.ts'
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
    const args = [
      '--settings', JSON.stringify(lockedSettings), '--sandbox', '--disable-slash-commands',
      '--input-format', 'stream-json', '--output-format', 'stream-json', ...(req.model ? ['--model', req.model] : []), '-p', ''
    ]
    const input = JSON.stringify({ event: 'user', message: { role: 'user', content: req.prompt } }) + '\n'
    return runDecoded(command, args, { cwd: req.cwd, input, signal: req.signal, timeoutMs: req.timeoutMs }, antigravityDecoder(emit))
  },
  async quota(command) {
    return parseAntigravityUsage((await runProcess(command, ['usage', '--json'], { timeoutMs: 30_000 })).stdout)
  },
  async models(command) {
    const { stdout } = await runProcess(command, ['models'], { timeoutMs: 40_000 })
    return stdout.split(/\r?\n/).map(line => line.split('\t')).filter(p => p.length === 2)
      .map(([id, name]) => ({ id: id!.trim(), name: name!.trim(), group: /^gemini/.test(id!) ? 'Gemini' : 'Claude ve GPT' }))
  }
}
