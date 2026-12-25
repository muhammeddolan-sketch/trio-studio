import http from 'node:http'
import type { AddressInfo } from 'node:net'

export type Kind = 'claude' | 'codex' | 'antigravity'
/** Limiti dolan hesaba sağlayıcının verdiği yanıtlar (HTTP 429). */
const full = (kind: Kind, resetAt: number) => ({
  claude: { type: 'error', error: { type: 'rate_limit_error', message: "This request would exceed your account's rate limit." } },
  codex: { error: { type: 'usage_limit_reached', message: 'The usage limit has been reached', plan_type: 'plus', resets_at: resetAt, resets_in_seconds: 5400 } },
  // Ayrıntı satırı olmayan 429'u agy geçici sayıp dakikalarca yeniden dener.
  antigravity: { error: { code: 429, message: 'You have exhausted your capacity on this model. Your quota will reset after 1h30m0s.', status: 'RESOURCE_EXHAUSTED', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'QUOTA_EXHAUSTED', domain: 'cloudcode-pa.googleapis.com', metadata: { quotaResetDelay: '1h30m0s' } }] } }
})[kind]

/** Modelin yanıtı: düz metin, araç çağrısı veya dolu limit. `group`: Codex MCP araçlarını sunucu adıyla gruplar. */
export type Reply = { limit: true } | { text: string } | { tool: string; group?: string; input: Record<string, unknown> }

/** Üç sağlayıcının model uç noktasını yerelde taklit eder. İstek başlıkları okunmaz. */
export async function fakeModel(plan: (request: { kind: Kind; turn: number; body: any }) => Reply) {
  const seen: { kind: Kind; body: any }[] = []
  const server = http.createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const json = (body: object) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    const kind: Kind | null = /generateContent/i.test(req.url!) ? 'antigravity' : /\/responses/.test(req.url!) ? 'codex' : /\/messages(\?|$)/.test(req.url!) ? 'claude' : null
    if (!kind || req.method !== 'POST') { json({}); return }
    const body = JSON.parse(raw)
    seen.push({ kind, body })
    const turn = seen.filter(x => x.kind === kind).length
    const step = plan({ kind, turn, body })
    if ('limit' in step) {
      const resetAt = Math.floor(Date.now() / 1000) + 5400
      const claude = { status: 'rejected', reset: resetAt, 'representative-claim': 'five_hour', '5h-status': 'rejected', '5h-reset': resetAt, '5h-utilization': '1.0' }
      const headers = kind === 'claude' ? Object.fromEntries(Object.entries(claude).map(([k, v]) => [`anthropic-ratelimit-unified-${k}`, String(v)])) : {}
      res.writeHead(429, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(full(kind, resetAt)))
      return
    }
    const stream = (events: (Record<string, any> & { type?: string })[]) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      for (const e of events) res.write(`${e.type ? `event: ${e.type}\n` : ''}data: ${JSON.stringify(e)}\n\n`)
      res.end()
    }
    if (kind === 'claude') {
      const call = 'tool' in step
      const message = { id: `m${turn}`, type: 'message', role: 'assistant', model: body.model, usage: { input_tokens: 1, output_tokens: 1 } }
      const stop = { stop_reason: call ? 'tool_use' : 'end_turn', stop_sequence: null }
      if (!body.stream) { json({ ...message, ...stop, content: [call ? { type: 'tool_use', id: `t${turn}`, name: step.tool, input: step.input } : { type: 'text', text: step.text }] }); return }
      stream([
        { type: 'message_start', message: { ...message, content: [], stop_reason: null, stop_sequence: null } },
        { type: 'content_block_start', index: 0, content_block: call ? { type: 'tool_use', id: `t${turn}`, name: step.tool, input: {} } : { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: call ? { type: 'input_json_delta', partial_json: JSON.stringify(step.input) } : { type: 'text_delta', text: step.text } },
        { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: stop, usage: { output_tokens: 1 } }, { type: 'message_stop' }
      ])
    } else if (kind === 'codex') {
      const item = 'tool' in step
        ? { type: 'function_call', id: `f${turn}`, call_id: `c${turn}`, name: step.tool, ...(step.group ? { namespace: step.group } : {}), arguments: JSON.stringify(step.input) }
        : { type: 'message', id: `m${turn}`, role: 'assistant', content: [{ type: 'output_text', text: step.text }] }
      stream([
        { type: 'response.created', response: { id: `r${turn}` } }, { type: 'response.output_item.done', output_index: 0, item },
        { type: 'response.completed', response: { id: `r${turn}`, usage: { input_tokens: 1, input_tokens_details: null, output_tokens: 1, output_tokens_details: null, total_tokens: 2 } } }
      ])
    } else {
      const part = 'tool' in step ? { functionCall: { name: step.tool, args: step.input } } : { text: step.text }
      const answer = { candidates: [{ index: 0, content: { role: 'model', parts: [part] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } }
      if (/stream/i.test(req.url!)) stream([answer])
      else json(answer)
    }
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen, close: () => { server.closeAllConnections(); server.close() } }
}

/** Modele sunulan araçların adları; gruplu olanlar "grup/ad". */
export const toolNames = (tools: any[] = []): string[] =>
  tools.flatMap(t => (t.functionDeclarations ? toolNames(t.functionDeclarations) : t.tools ? toolNames(t.tools).map(n => `${t.name}/${n}`) : [t.name ?? t.type]))
