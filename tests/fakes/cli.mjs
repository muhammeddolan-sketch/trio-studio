// Üç aracın çıktı biçimini taklit eder. Davranışı istek metnindeki [komut:…] işaretleri belirler.
// Kullanım: node cli.mjs <durum.json> <claude|codex|antigravity> …araç argümanları
import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'

const [stateFile, provider, ...args] = process.argv.slice(2)
const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
const out = x => process.stdout.write(JSON.stringify(x) + '\n')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const log = x => fs.appendFileSync(stateFile + '.log', JSON.stringify({ provider, at: Date.now(), ...x }) + '\n')
const quota = { h: 80, w: 90, ...state.quota?.[provider] }
const future = Math.floor(Date.now() / 1000) + 7200

async function stdin() {
  let text = ''
  for await (const chunk of process.stdin) text += chunk
  return text
}

// Claude hesabına bağlı hizmetler: stdin açık kalır, durum ve izin satır satır konuşulur.
const linked = provider === 'claude' && args.includes('--input-format')
const lines = linked && createInterface({ input: process.stdin })[Symbol.asyncIterator]()
const toolName = (server, tool) => `mcp__claude_ai_${server.replaceAll(' ', '_')}__${tool}`
async function receive(type) {
  for (;;) {
    const { value, done } = await lines.next()
    if (done) process.exit(0)
    const x = JSON.parse(value)
    if (x.type === type) return x
    const allowed = JSON.parse(args[args.indexOf('--settings') + 1]).allowedMcpServers.map(s => s.serverUrl)
    const servers = (state.connectors ?? []).filter(c => allowed.includes(c.url) || allowed.includes('https://*'))
    out({ type: 'control_response', response: { subtype: 'success', request_id: x.request_id, response: {
      mcpServers: servers.map(({ name, url, status = 'connected', tools }) => ({
        name: `claude.ai ${name}`, status, source: 'claudeai', config: { type: 'claudeai-proxy', url }, tools: status === 'connected' ? [...Object.entries(tools).map(([name, readOnly]) => ({ name, annotations: { readOnly } })), { name: 'ekran', _meta: { ui: { visibility: ['app'] } } }] : undefined
      }))
    } } })
  }
}

if (args[0] === '--version') { console.log(`9.9.9 (${provider})`); process.exit(0) }
if (args[0] === 'models') { console.log('gemini-sahte\tGemini Sahte\nclaude-sahte\tClaude Sahte'); process.exit(0) }
if (args[0] === 'plugin') { out(state.plugins?.[provider] ?? []); process.exit(0) }
if (args[0] === 'usage') {
  const group = (name, h, w) => ({ name, buckets: [{ window: 'weekly', remaining_fraction: w / 100, reset_time: new Date(future * 1000).toISOString() }, { window: '5h', remaining_fraction: h / 100, reset_time: new Date(future * 1000).toISOString() }] })
  out({ command: { data: { groups: [group('Gemini Models', quota.h, quota.w), group('Claude and GPT models', 100, 100)] } } })
  process.exit(0)
}
if (args[1] === '/usage') {
  const d = new Date(future * 1000)
  console.log(`Current session: ${100 - quota.h}% used · resets ${d.getHours() % 12 || 12}${d.getHours() < 12 ? 'am' : 'pm'}\nCurrent week (all models): ${100 - quota.w}% used`)
  process.exit(0)
}
if (args[0] === 'app-server') {
  process.stdin.on('data', chunk => {
    for (const line of String(chunk).split('\n').filter(Boolean)) {
      const x = JSON.parse(line)
      if (x.method === 'initialize') out({ id: x.id, result: {} })
      if (x.method === 'account/rateLimits/read') out({ id: x.id, result: { rateLimits: { primary: { usedPercent: 100 - quota.h, windowDurationMins: 300, resetsAt: future }, secondary: { usedPercent: 100 - quota.w, windowDurationMins: 10080, resetsAt: future } } } })
      if (x.method === 'config/read') out({ id: x.id, result: { config: { mcp_servers: state.mcp ?? {} } } })
      if (x.method === 'model/list') out({ id: x.id, result: { data: [{ id: 'gpt-sahte', displayName: 'GPT Sahte' }] } })
    }
  })
  process.stdin.on('end', () => process.exit(0))
} else {
  let prompt = linked ? (await receive('user')).message.content : await stdin()
  if (provider === 'antigravity') prompt = JSON.parse(prompt).message.content
  const dispatch = prompt.startsWith('Trio Studio ana asistanı olarak kullanıcının işini')
  const summary = prompt.startsWith('Trio Studio ana asistanı olarak kullanıcıya')
  const request = dispatch || summary ? '' : prompt.split('\n## İstek\n').at(-1)
  const role = prompt.match(/## Rolün: (.+)/)?.[1]
  const mark = name => [...request.matchAll(new RegExp(`\\[${name}:([^\\]]*)\\]`, 'g'))].map(m => m[1])
  const review = prompt.includes('TRIO-SONUÇ')
  const fixing = prompt.includes('## Giderilecek sorun')
  const canWrite = provider === 'claude' ? args.includes('acceptEdits') : provider === 'codex' ? args.includes('workspace-write') : prompt.includes('@@trio degistir yol')
  const say = [`${role} yanıtı${fixing ? ' (düzeltme)' : ''}`]
  if (request.includes('[secim]') && !prompt.includes('Biçim seçilsin mi? →')) {
    say.push('```trio-soru\n{"soru":"Biçim seçilsin mi?","secenekler":["CSV","JSON"],"oneri":2}\n```')
  }
  if (request.includes('[uzun-plan]') && !canWrite) say.push('Plan adımı. '.repeat(180) + 'PLAN-SONU')
  if (prompt.includes('TRIO-HEDEF: TAMAM')) {
    const done = canWrite === false && fs.readFileSync('src/login.js', 'utf8').includes('düzeltildi')
    say.push(done ? 'TRIO-HEDEF: TAMAM' : 'Düzeltme eksik.\nTRIO-HEDEF: EKSİK')
  }
  log({ role, args, keys: Object.keys(process.env).filter(k => /^(ANTHROPIC_|TRIO_|ELECTRON_)/.test(k)), cwd: process.cwd(), canWrite, fixing, prompt, dispatch, summary })

  if (provider === 'claude') out({ type: 'system', subtype: 'init', model: 'claude-sahte' })
  if (provider === 'codex') out({ type: 'thread.started' })
  if (provider === 'antigravity') out({ event: 'init', init: { model: 'gemini-sahte' } })

  const edit = (rel, content) => {
    if (provider === 'antigravity') { say.push(`@@trio dosya ${rel}\n${content}\n@@trio son`); return }
    const file = path.resolve(rel)
    const exists = fs.existsSync(file)
    if (provider === 'claude') out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: rel, name: exists ? 'Edit' : 'Write', input: { file_path: file } }] } })
    else out({ type: 'item.started', item: { id: rel, type: 'file_change', status: 'in_progress', changes: [{ path: file, kind: exists ? 'update' : 'add' }] } })
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
    if (provider === 'claude') out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: rel, is_error: false }] } })
    else out({ type: 'item.completed', item: { id: rel, type: 'file_change', status: 'completed', changes: [{ path: file, kind: exists ? 'update' : 'add' }] } })
  }
  // [kal]: düzeltme turunda hiçbir şeyi değiştirmez.
  if (canWrite && !(fixing && request.includes('[kal]'))) {
    for (const m of mark('yaz')) { const [rel, ...rest] = m.split('='); edit(rel, rest.join('=').replaceAll('\\n', '\n') + (fixing ? ' düzeltildi' : '')) }
    for (const rel of mark('sil')) provider === 'antigravity' ? say.push(`@@trio sil ${rel}`) : fs.rmSync(rel)
  }
  // [mcp:sunucu/araç:{girdi}]: geçide gerçek MCP istemcisiyle gider; adresi, anahtarı ve izni aracın kendi yolundan okur.
  for (const m of mark('mcp')) {
    const [, name, tool, input] = m.match(/^([^/]+)\/([^:]+):(.*)$/)
    const after = flag => args[args.indexOf(flag) + 1]
    const s = {
      claude() {
        const { url, headers } = JSON.parse(after('--mcp-config')).mcpServers[name]
        return { url, auth: headers.Authorization.replace('${TRIO_MCP}', process.env.TRIO_MCP), allowed: after('--allowedTools').split(',').includes(`mcp__${name}`) }
      },
      codex() {
        const [, url, key, mode] = args.find(a => a.startsWith(`mcp_servers.${name}=`)).match(/url="([^"]+)",bearer_token_env_var="(\w+)",default_tools_approval_mode="(\w+)"/)
        return { url, auth: `Bearer ${process.env[key]}`, allowed: mode === 'approve' }
      },
      antigravity() {
        const { serverUrl, headers } = JSON.parse(fs.readFileSync('.agents/mcp_config.json', 'utf8')).mcpServers[name]
        const { toolPermission, permissions } = JSON.parse(after('--settings'))
        return { url: serverUrl, auth: headers.Authorization, allowed: toolPermission === 'request-review' && permissions.allow.includes(`mcp(${name}/*)`) && !permissions.deny.includes('mcp(*)') }
      }
    }[provider]()
    if (!s.allowed) throw new Error('Araç kendi izin kuralına takıldı')
    if (provider === 'claude') out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: m, name: `mcp__${name}__${tool}`, input: JSON.parse(input) }] } })
    if (provider === 'codex') out({ type: 'item.started', item: { id: m, type: 'mcp_tool_call', server: name, tool, status: 'in_progress' } })
    if (provider === 'antigravity') out({ step_update: { step_index: 1, state: 'DONE', step_type: 'tool', tool_name: 'call_mcp_tool' } })
    const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client')
    const client = new Client({ name: 'sahte', version: '1.0.0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(s.url), { requestInit: { headers: { Authorization: s.auth } } }))
    const { tools } = await client.listTools()
    const result = await client.callTool({ name: tool, arguments: JSON.parse(input) }, { timeout: 60_000 })
    log({ mcp: { url: s.url, auth: s.auth, tools: tools.map(t => t.name), instructions: client.getInstructions(), result } })
    say.push(result.content[0].text)
    await client.close()
  }
  // [hesap:Bağlantı/araç:{girdi}]: Claude hesabındaki hizmete gider; önce Trio'ya sorar.
  for (const m of linked ? mark('hesap') : []) {
    const [, server, tool, input] = m.match(/^([^/]+)\/([^:]+):(.*)$/)
    const name = toolName(server, tool)
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: m, name, input: JSON.parse(input) }] } })
    out({ type: 'control_request', request_id: m, request: { subtype: 'can_use_tool', tool_name: name, mcp_server: { name: `claude.ai ${server}`, source: state.source ?? 'claudeai' }, input: JSON.parse(input), tool_use_id: m } })
    const { behavior, message } = (await receive('control_response')).response.response
    const content = behavior === 'allow' ? `HESAPTA ÇALIŞTI ${tool}` : message
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: m, is_error: behavior !== 'allow', content }] } })
    say.push(content)
  }
  say.push(...mark('metin'))
  // [liste:a|b]: ilk madde bitmiş, ikincisi sürerken [bekle] ile durur; sonunda [yarim] yoksa hepsi biter.
  const [todo] = canWrite ? mark('liste') : []
  if (todo) {
    if (!prompt.includes('İş listen var')) say.push('```trio-liste\n' + todo.split('|').map(x => `- ${x}`).join('\n') + '\n```')
    say.push('TRIO-ADIM: 2')
    const live = say.join('\n\n')
    if (provider === 'codex') out({ type: 'item.completed', item: { id: 'ara', type: 'agent_message', text: live, phase: 'commentary' } })
    if (provider === 'claude') out({ type: 'assistant', message: { content: [{ type: 'text', text: live }] } })
  }
  if (provider === 'claude') { out({ type: 'stream_event', event: { delta: { type: 'text_delta', text: 'Yarım ' } } }) }
  // [bekle:500] hepsini, [bekle:claude:500] yalnız o aracı bekletir.
  for (const m of mark('bekle').map(m => m.split(':'))) if (m.length === 1 || m[0] === provider) await sleep(Number(m.at(-1)))
  for (const c of mark('istek')) say.push('```trio-istek\n' + JSON.stringify({ komut: c, neden: 'Gerekli' }) + '\n```')
  for (const c of mark('hafiza')) say.push('```trio-hafiza\n' + JSON.stringify({ tur: 'karar', metin: c }) + '\n```')
  if (review) say.push(request.includes('[duzelt]') ? 'Hata var\nTRIO-SONUÇ: DÜZELT' : 'TRIO-SONUÇ: ONAY')
  if (todo && (!request.includes('[yarim]') || prompt.includes('İş listen var'))) say.push('TRIO-ADIM: BİTTİ')
  // Özet, uzmanın çitli bloklarını yalnız istem bunu isterse taşır: ilk satır yönerge, ikincisi veridir.
  const recap = () => {
    const [rule, data] = prompt.split('\n')
    const blocks = rule.includes('çalıştıracağı komutları atlama') ? JSON.parse(data).sonuçlar.flatMap(r => r.sonuç.match(/```(?!trio-)\w+\n[\s\S]*?```/g) ?? []) : []
    return ['Ana asistan sonucu.', ...blocks].join('\n\n')
  }
  const text = dispatch ? JSON.stringify(state.assignments ?? []) : summary ? recap() : say.join('\n\n')
  // Durum dosyasındaki "fail" görev sürerken de değişebilir: bağlantının yarıda kopması böyle benzetilir.
  // "failIn" yalnız denetimi (review) veya düzeltme turunu (fixing) düşürür.
  const now = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  const fail = (!now.failIn || { review, fixing }[now.failIn] ? now.fail : null) ?? mark('hata').map(m => m.split(':')).find(([p]) => p === provider)?.[1]
  const messages = { quota: "You've hit your usage limit", auth: 'Not logged in', network: 'fetch failed ENOTFOUND', unknown: 'beklenmeyen' }

  if (provider === 'claude') {
    if (!fail) out({ type: 'assistant', message: { content: [{ type: 'text', text }] } })
    out({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 1 - quota.h / 100, resetsAt: future }, seven_day: { utilization: 1 - quota.w / 100, resetsAt: future } } } })
    out({ type: 'result', subtype: 'success', is_error: !!fail, result: fail ? messages[fail] : text, usage: { input_tokens: 10, output_tokens: 5 } })
  } else if (provider === 'codex') {
    if (fail) out({ type: 'turn.failed', error: { message: messages[fail] } })
    else { out({ type: 'item.completed', item: { id: 'm', type: 'agent_message', text, phase: 'final_answer' } }); out({ type: 'turn.completed', usage: { input_tokens: 10, cached_input_tokens: 4, output_tokens: 5 } }) }
  } else {
    if (!fail) out({ step_update: { step_index: 1, state: 'DONE', step_type: 'agent_response', text_delta: text } })
    out({ result: fail ? { status: 'ERROR', error: messages[fail] } : { status: 'SUCCESS', response: text, usage: { input_tokens: 10, output_tokens: 5 } } })
  }
  process.exit(fail ? 1 : 0)
}
