import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createMcpHandler, Server } from '@modelcontextprotocol/server'
import type { McpServer, ProviderId } from '../../src/shared/types/domain.ts'
import { closers, writeFiles } from '../helpers.ts'
import { studio } from '../studio.ts'

const server = fileURLToPath(new URL('../fakes/mcp.mjs', import.meta.url))
const until = async <T>(read: () => T | undefined | false) => {
  for (let i = 0; i < 1000; i++) { const value = read(); if (value) return value; await new Promise(r => setTimeout(r, 10)) }
  throw new Error(`Beklenen durum oluşmadı: ${read}`)
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }

/** Claude ayarında tanımlı "yanki" sunucusuyla gerçek geçit: araçların yanıtı sahte, MCP konuşması gerçektir. */
async function ready(mode: McpServer['mode'] = 'ask', extra: string[] = []) {
  const s = await studio({ 'a.js': '1' })
  const log = path.join(s.dir, 'mcp.log')
  const define = (servers: Record<string, unknown>) => writeFiles(path.join(s.dir, 'ev'), { '.claude.json': JSON.stringify({ mcpServers: servers }) })
  define({ yanki: { command: process.execPath, args: [server, log, ...extra], env: { DENEME: 'gizli-deger' } } })
  if (mode !== 'off') await s.mcp.setMode(s.project, 'claude:yanki', mode)
  const lines = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').slice(0, -1).map(l => JSON.parse(l)) : [])
  return {
    ...s, define, starts: () => lines().filter(l => l.started), served: () => lines().filter(l => l.tool).map(l => `${l.tool} ${l.args.metin}`),
    asked: () => until(() => s.permissions.pending()[0]), tools: (id: string) => s.engine.events(id).filter(e => e.type === 'tool').map(e => `${e.data.status} ${e.data.target}`)
  }
}

describe('MCP geçidi (araç yanıtları sahte)', { concurrency: 6 }, () => {
  for (const provider of ['claude', 'codex', 'antigravity'] as ProviderId[]) it(`${provider}: çağrı onaydan önce sunucuya gitmez, onaylanınca yanıtı döner`, async () => {
    const s = await ready()
    const { id } = s.send('a.js dosyasını açıkla [mcp:yanki/yaz:{"metin":"elma"}]', { provider })
    const approval = await s.asked()
    assert.deepEqual([approval.action, approval.title, approval.risk, approval.taskId], ['mcp.call', 'yanki: yaz', 'high', id])
    assert.deepEqual(JSON.parse(approval.details[0]!), { metin: 'elma' })
    assert.equal(s.engine.get(id).status, 'running')
    assert.deepEqual(s.served(), [])
    assert.deepEqual(s.tools(id), ['started yanki: yaz {"metin":"elma"}'])
    await s.engine.decide(approval.id, true)
    const task = await s.wait(id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    assert.match(s.reply(task).content, /YAZILDI elma/)
    assert.deepEqual(s.tools(id), ['done yanki: yaz {"metin":"elma"}'], 'çağrı bir kez yazılır')
    const [call, { mcp }] = s.calls()
    assert.equal(call.provider, provider)
    assert.deepEqual([mcp.tools, mcp.instructions], [['oku', 'yaz'], 'Yankı sunucusu yönergesi.'])
    assert.match(call.prompt, /## MCP sunucuları\nBağlı: yanki\./)
    assert.equal(call.prompt.includes('ToolName "yaz"'), provider === 'antigravity', 'şema yalnız kendisi göremeyene yazılır')
    assert.ok(!JSON.stringify(call.args).includes(mcp.auth.slice(7)), 'anahtar komut satırında görünmez')
    assert.deepEqual(s.starts().map(x => [x.cwd, x.trio, x.token]), [[s.root, [], 'gizli-deger']])
    assert.ok(s.notes.includes('Onay bekliyor'))
  })

  it('reddedilen çağrı hiç gitmez, asistan bunu öğrenip sürdürür', async () => {
    const s = await ready()
    const { id } = s.send('Merhaba [mcp:yanki/yaz:{"metin":"elma"}]', { provider: 'claude' })
    await s.engine.decide((await s.asked()).id, false)
    const task = await s.wait(id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    assert.deepEqual(s.served(), [])
    assert.match(s.reply(task).content, /izin vermedi/)
    assert.equal(s.calls()[1].mcp.result.isError, true)
    assert.deepEqual(s.tools(id), ['denied yanki: yaz {"metin":"elma"}'])
  })

  it('"okuyanı sormadan çalıştır" yalnız okuyan aracı serbest bırakır', async () => {
    const s = await ready('read')
    const { id } = s.send('Merhaba [mcp:yanki/oku:{"metin":"bir"}] [mcp:yanki/yaz:{"metin":"iki"}]', { provider: 'claude' })
    const approval = await s.asked()
    assert.equal(approval.title, 'yanki: yaz')
    assert.deepEqual(s.served(), ['oku bir'])
    await s.engine.decide(approval.id, true)
    await s.wait(id)
    assert.deepEqual(s.served(), ['oku bir', 'yaz iki'])
  })

  it('"bu görevde sorma" yalnız o araç ve o görev için geçerlidir', async () => {
    const s = await ready()
    const { id } = s.send('Merhaba [mcp:yanki/yaz:{"metin":"bir"}] [mcp:yanki/yaz:{"metin":"iki"}] [mcp:yanki/oku:{"metin":"üç"}]', { provider: 'claude' })
    await s.engine.decide((await s.asked()).id, true, true)
    const next = await until(() => s.permissions.pending().find(a => a.title === 'yanki: oku'))
    assert.deepEqual(s.served(), ['yaz bir', 'yaz iki'])
    await s.engine.decide(next.id, true)
    await s.wait(id)
    const again = s.send('Yeniden [mcp:yanki/yaz:{"metin":"dört"}]', { provider: 'claude' })
    assert.equal((await s.asked()).title, 'yanki: yaz', 'yeni görev yeniden sorar')
    s.engine.cancel(again.id)
    assert.equal((await s.wait(again.id)).status, 'cancelled')
    assert.deepEqual(s.permissions.pending(), [], 'iptal edilen görevin sorusu ekranda kalmaz')
    assert.deepEqual(s.served(), ['yaz bir', 'yaz iki', 'oku üç'])
    assert.equal(s.starts().length, 1, 'görevler aynı bağlantıyı paylaşır')
  })

  it('araç yarıda kalırsa yerine geçen, yapılmış çağrıyı bilir', async () => {
    const s = await ready()
    const { id } = s.send('Merhaba [mcp:yanki/yaz:{"metin":"elma"}] [hata:claude:quota]', { provider: 'claude' })
    await s.engine.decide((await s.asked()).id, true)
    const again = await until(() => s.permissions.pending()[0])
    const next = s.calls().find(c => c.prompt && c.provider !== 'claude')
    assert.match(next.prompt, /daha önce yapılan çağrılar[^]*- yanki: yaz \{"metin":"elma"\}/)
    assert.ok(!s.calls()[0].prompt.includes('daha önce yapılan'))
    await s.engine.decide(again.id, false)
    await s.wait(id)
    assert.deepEqual(s.served(), ['yaz elma'])
  })

  it('adresli sunucu: başlıktaki ortam değişkeni bağlanırken dolar, listede görünmez', async () => {
    const s = await ready('off')
    const heard: unknown[] = []
    const handler = createMcpHandler(() => {
      const server = new Server({ name: 'uzak', version: '1.0.0' }, { capabilities: { tools: {} } })
      server.setRequestHandler('tools/list', () => ({ tools: [{ name: 'sor', inputSchema: { type: 'object' } }, { name: 'sil', inputSchema: { type: 'object' } }] }))
      server.setRequestHandler('tools/call', ({ params }) => ({ content: [{ type: 'text', text: `YANIT ${params.arguments!.metin}` }] }))
      return server
    })
    const listener = http.createServer(async (req, res) => {
      heard.push(req.headers['x-anahtar'])
      const response = await handler.fetch(new Request('http://127.0.0.1/', { method: req.method, headers: req.headers as Record<string, string>, ...(req.method === 'POST' ? { body: Buffer.concat(await req.toArray()) } : {}) }))
      res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()))
    })
    await new Promise<void>(resolve => listener.listen(0, '127.0.0.1', resolve))
    closers.unshift(() => { listener.closeAllConnections(); listener.close() })
    process.env.DENEME_ANAHTARI = 'cok-gizli'
    s.define({ 'uzak sunucu': { type: 'http', url: `http://127.0.0.1:${(listener.address() as AddressInfo).port}/?key=1`, headers: { 'X-Anahtar': '${DENEME_ANAHTARI}' }, disabledTools: ['sil'] } })
    await s.mcp.setMode(s.project, 'claude:uzak sunucu', 'ask')
    assert.ok(!/key|gizli/i.test(JSON.stringify(await s.mcp.list(s.project))))
    assert.deepEqual((await s.mcp.check(s.project, 'claude:uzak sunucu')).tools, 1)
    const { id } = s.send('Merhaba [mcp:uzak_sunucu/sor:{"metin":"elma"}]', { provider: 'codex' })
    await s.engine.decide((await s.asked()).id, true)
    assert.match(s.reply(await s.wait(id)).content, /YANIT elma/)
    assert.deepEqual([...new Set(heard)], ['cok-gizli'])
  })

  it('açık eklentilerin sunucuları ve skill\'leri kullanılır, kapalı olanınki görünmez', async () => {
    const s = await ready('off')
    s.define({})
    const dir = (name: string) => path.join(s.dir, 'eklenti', name)
    const local = (log: string) => ({ command: process.execPath, args: [server, log] })
    writeFiles(path.join(s.dir, 'eklenti'), {
      'duz/.mcp.json': JSON.stringify({ uzak: { type: 'http', url: 'https://ornek.com/mcp' }, bos: { type: 'http', url: '' } }),
      'sarili/.claude-plugin/plugin.json': JSON.stringify({ name: 'sarili', mcpServers: './sunucu.json' }),
      'sarili/sunucu.json': JSON.stringify({ mcpServers: { yanki: local('${CLAUDE_PLUGIN_ROOT}/mcp.log') } }),
      'sarili/skills/dugme/SKILL.md': '---\ndescription: Düğme kuralları\n---\nDüğme YEŞİL olur.', 'sarili/hooks/hooks.json': '{"hooks":{}}',
      'kapali/.mcp.json': JSON.stringify({ x: { command: 'x' } }), 'kapali/skills/y/SKILL.md': 'y',
      'agy/mcp_config.json': JSON.stringify({ mcpServers: { goreli: local('mcp.log'), uzak: { serverUrl: 'https://ornek.com/mcp' } } })
    })
    fs.writeFileSync(path.join(s.dir, 'durum.json'), JSON.stringify({ plugins: {
      claude: [{ id: 'duz@pazar', enabled: true, installPath: dir('duz') }, { id: 'sarili@pazar', enabled: true, installPath: dir('sarili') }, { id: 'kapali@pazar', enabled: false, installPath: dir('kapali') }, { id: 'yerlesik@pazar', enabled: true }],
      antigravity: [{ name: 'agy', enabled: true, path: dir('agy') }]
    } }))
    assert.deepEqual((await s.mcp.list(s.project)).map(m => [m.id, m.mode]), [['claude:duz:uzak', 'off'], ['claude:sarili:yanki', 'off'], ['antigravity:agy:goreli', 'off']], 'aynı adres iki eklentide de varsa bir kez görünür')
    for (const id of ['claude:sarili:yanki', 'antigravity:agy:goreli']) {
      await s.mcp.setMode(s.project, id, 'read')
      assert.equal((await s.mcp.check(s.project, id)).error, null)
    }
    assert.ok(fs.existsSync(path.join(dir('sarili'), 'mcp.log')) && fs.existsSync(path.join(dir('agy'), 'mcp.log')), 'komut eklentinin kendi klasörünü bulur')
    const { id } = s.send('/sarili:dugme a.js dosyasını açıkla [mcp:sarili_yanki/oku:{"metin":"elma"}]', { provider: 'claude' })
    assert.match(s.reply(await s.wait(id)).content, /OKUNDU elma/)
    const [{ prompt }] = s.calls()
    assert.match(prompt, /## Seçilen skill: sarili:dugme[^]*<skill>\nDüğme YEŞİL olur\.\n<\/skill>/)
    assert.match(prompt, /## MCP sunucuları\nBağlı: [^\n]*sarili_yanki/)
  })

  it('açılmamış veya açıldıktan sonra değişmiş sunucu çalışmaz', async () => {
    const s = await ready('off')
    assert.deepEqual((await s.mcp.list(s.project)).map(m => [m.id, m.mode, m.changed]), [['claude:yanki', 'off', false]])
    await assert.rejects(s.mcp.check(s.project, 'claude:yanki'), /Önce sunucuyu aç/)
    await s.wait(s.send('Merhaba', { provider: 'claude' }).id)
    await s.mcp.setMode(s.project, 'claude:yanki', 'ask')
    s.define({ yanki: { command: 'baska-program' } })
    assert.deepEqual((await s.mcp.list(s.project)).map(m => [m.target, m.mode, m.changed]), [['baska-program', 'off', true]])
    const { id } = await s.wait(s.send('Selam', { provider: 'claude' }).id)
    assert.match(String(s.engine.events(id).find(e => e.type === 'warning')!.data.text), /^yanki kullanılmadı: tanımı değişmiş/)
    for (const call of s.calls()) assert.ok(!call.args.includes('--mcp-config') && !call.prompt.includes('MCP sunucuları'))
    assert.deepEqual(s.starts(), [])
  })

  it('bağlanamayan sunucu görevi durdurmaz, süreci arkada kalmaz', async () => {
    const s = await ready('ask', ['bozuk'])
    const task = await s.wait(s.send('Merhaba', { provider: 'claude' }).id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    const warning = s.engine.events(task.id).find(e => e.type === 'warning')!
    assert.match(String(warning.data.text), /^yanki bağlanamadı: .*Açılamadı.*DENEME ayarı eksik/)
    assert.ok(!s.calls()[0].prompt.includes('MCP sunucuları'))
    assert.match((await s.mcp.check(s.project, 'claude:yanki')).error!, /Açılamadı/)
    const before = s.starts().length
    const team = await s.wait(s.send('@ekip a.js dosyasını düzelt').id)
    assert.ok(team.steps.length > 2)
    assert.equal(s.engine.events(team.id).filter(e => e.type === 'warning').length, 1, 'görev başına bir kez denenir')
    assert.equal(s.starts().length, before + 1)
    await until(() => s.starts().every(x => !alive(x.pid)))
  })

  it('geçit anahtarsız, tarayıcıdan veya adım bittikten sonra gelen isteği almaz', async () => {
    const s = await ready('read')
    const { id } = s.send('Merhaba [mcp:yanki/oku:{"metin":"bir"}] [bekle:700]', { provider: 'claude' })
    const { url, auth } = (await until(() => s.calls()[1])).mcp
    const status = (headers: http.OutgoingHttpHeaders, target = url) => new Promise<number>((resolve, reject) => http.request(target, {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }
    }, res => { res.resume(); resolve(res.statusCode!) }).on('error', reject).end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })))
    assert.equal(await status({ authorization: auth }), 200)
    assert.equal(await status({}), 403)
    assert.equal(await status({ authorization: auth + '0' }), 403)
    assert.equal(await status({ authorization: auth }, url + 'x'), 403)
    assert.equal(await status({ authorization: auth, origin: 'https://ornek.com' }), 403)
    assert.equal(await status({ authorization: auth, host: 'ornek.com' }), 403)
    await s.wait(id)
    assert.equal(await status({ authorization: auth }), 403)
  })
})
