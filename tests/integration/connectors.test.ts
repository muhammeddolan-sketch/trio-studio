import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import type { McpServer, ProviderId, Task } from '../../src/shared/types/domain.ts'
import { fullTeam, studio } from '../studio.ts'

const gmail = { name: 'Gmail', url: 'https://gmail.ornek/mcp', tools: { ara: true, gonder: false } }
const takvim = { name: 'Google Takvim', url: 'https://takvim.ornek/mcp', tools: { listele: true } }
const figma = { name: 'Figma', url: 'https://figma.ornek/mcp', status: 'needs-auth', tools: {} }

/** Hesap ve araç yanıtları sahtedir; izin kapısı, görev kaydı ve araçla konuşma yolu gerçektir. */
async function ready(modes: Record<string, McpServer['mode']> = {}, state: object = {}) {
  const s = await studio({ 'a.js': '1' })
  fs.writeFileSync(path.join(s.dir, 'durum.json'), JSON.stringify({ connectors: [gmail, takvim, figma], ...state }))
  const list = await s.mcp.connectors()
  for (const [name, mode] of Object.entries(modes)) s.mcp.setConnector(name, mode)
  return {
    ...s, list, warnings: (task: Task) => s.engine.events(task.id).filter(e => e.type === 'warning').map(e => e.data.text),
    tools: (task: Task) => s.engine.events(task.id).filter(e => e.type === 'tool').map(e => `${e.data.action} ${e.data.status} ${e.data.target}`),
    asked: async () => {
      for (let i = 0; i < 1000; i++) { const a = s.permissions.pending()[0]; if (a) return a; await new Promise(r => setTimeout(r, 10)) }
      throw new Error('Onay sorulmadı')
    }
  }
}
const setting = (args: string[]) => JSON.parse(args[args.indexOf('--settings') + 1]!)

describe('Claude hesabındaki bağlantılar (araç ve hesap yanıtları sahte)', { concurrency: 6 }, () => {
  it('liste hesaptan okunur, hepsi kapalı başlar, yalnız listedeki açılır', async () => {
    const s = await ready()
    assert.deepEqual(s.list.map(c => [c.name, c.ready, c.tools, c.reads]), [['Gmail', true, 2, 1], ['Google Takvim', true, 1, 1], ['Figma', false, 0, 0]])
    assert.throws(() => s.mcp.setConnector('Başka', 'ask'), /bulunamadı/)
    await s.wait(s.send('Merhaba', { provider: 'claude' }).id)
    const { args, prompt } = s.calls()[0]
    assert.ok(args.includes('--strict-mcp-config') && !args.includes('--input-format') && !prompt.includes('MCP sunucuları'))
  })

  it('çağrı onay ister; onaylanınca çalışır ve göreve yazılır', async () => {
    const s = await ready({ Gmail: 'ask' })
    const { id } = s.send('a.js dosyasını açıkla [hesap:Gmail/gonder:{"kime":"x"}]', { provider: 'claude' })
    const approval = await s.asked()
    assert.deepEqual([approval.action, approval.title, approval.taskId, JSON.parse(approval.details[0]!)], ['mcp.call', 'Gmail: gonder', id, { kime: 'x' }])
    assert.deepEqual(s.tools(s.engine.get(id)), ['mcp started Gmail: gonder {"kime":"x"}'])
    await s.engine.decide(approval.id, true)
    const task = await s.wait(id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    assert.match(s.reply(task).content, /HESAPTA ÇALIŞTI gonder/)
    assert.deepEqual(s.tools(task), ['mcp done Gmail: gonder {"kime":"x"}'])
    const { args, prompt } = s.calls()[0]
    assert.deepEqual(setting(args), { allowedMcpServers: [{ serverUrl: gmail.url }] }, 'yalnız açılan bağlantının adresi verilir')
    assert.ok(!args.includes('--strict-mcp-config') && !args.includes('dontAsk'))
    assert.match(prompt, /## MCP sunucuları\nBağlı: Gmail\./)
    const again = s.send('a.js dosyasını yeniden açıkla [hesap:Gmail/gonder:{}]', { provider: 'claude' })
    await s.asked()
    s.engine.cancel(again.id)
    assert.equal((await s.wait(again.id)).status, 'cancelled')
    assert.deepEqual(s.permissions.pending(), [], 'iptal edilen görevin sorusu ekranda kalmaz')
  })

  it('reddedilen çağrı çalışmaz, "bu görevde sorma" yalnız o araca geçer', async () => {
    const s = await ready({ Gmail: 'ask' })
    const { id } = s.send('Merhaba [hesap:Gmail/ara:{"n":1}] [hesap:Gmail/ara:{"n":2}] [hesap:Gmail/gonder:{"n":3}]', { provider: 'claude' })
    await s.engine.decide((await s.asked()).id, true, true)
    const next = await s.asked()
    assert.equal(next.title, 'Gmail: gonder')
    await s.engine.decide(next.id, false)
    const task = await s.wait(id)
    assert.deepEqual(s.tools(task), ['mcp done Gmail: ara {"n":1}', 'mcp done Gmail: ara {"n":2}', 'mcp denied Gmail: gonder {"n":3}'])
    assert.match(s.reply(task).content, /izin vermedi/)
  })

  it('"okuyanı sormadan çalıştır" yalnız okuyan aracı serbest bırakır', async () => {
    const s = await ready({ Gmail: 'read', 'Google Takvim': 'read' })
    const { id } = s.send('Merhaba [hesap:Google Takvim/listele:{}] [hesap:Gmail/ara:{}] [hesap:Gmail/gonder:{}]', { provider: 'claude' })
    const approval = await s.asked()
    assert.equal(approval.title, 'Gmail: gonder')
    await s.engine.decide(approval.id, true)
    assert.deepEqual(s.tools(await s.wait(id)), ['mcp done Google Takvim: listele {}', 'mcp done Gmail: ara {}', 'mcp done Gmail: gonder {}'])
  })

  it('aynı adı taşıyan ama hesaptan gelmeyen sunucuya sorulmadan izin verilmez', async () => {
    const s = await ready({ Gmail: 'read' }, { source: 'project' })
    const task = await s.wait(s.send('Merhaba [hesap:Gmail/ara:{}]', { provider: 'claude' }).id)
    assert.deepEqual(s.tools(task), ['mcp denied Gmail: ara {}'])
    assert.deepEqual(s.permissions.pending(), [])
  })

  it('adı geçen bağlantı işi Claude\'a taşır; seçilen asistan değişmez', async () => {
    const s = await ready({ Gmail: 'read' })
    const plan = (provider: ProviderId | null) => s.engine.preview(s.project.id, { text: 'Gmail\'e taslak yaz', attachments: [], files: [], teamId: null, agentId: null, provider, model: null, effort: null, skip: [] }).steps.map(x => [x.agentName, x.provider, x.note])
    assert.deepEqual(plan(null), [['Backend Geliştirici', 'claude', 'Gmail yalnız Claude\'da bağlı']])
    assert.deepEqual(plan('codex'), [['Backend Geliştirici', 'codex', null]])
    const end = await s.wait(s.send('Gmail\'e bakıp taslak yaz [hesap:Gmail/ara:{}]').id)
    assert.equal(end.status, 'succeeded', end.error ?? '')
    assert.deepEqual([s.tools(end), s.calls().map(c => c.provider)], [['mcp done Gmail: ara {}'], ['claude']])
    assert.match(s.reply(end).content, /HESAPTA ÇALIŞTI ara/)
  })

  it('Codex ve Antigravity adımı bağlantıları görmez', async () => {
    const s = await ready({ Gmail: 'ask' })
    for (const provider of ['codex', 'antigravity'] as const) await s.wait(s.send('Merhaba', { provider }).id)
    for (const call of s.calls()) assert.ok(!call.prompt.includes('Gmail') && !JSON.stringify(call.args).includes('gmail'))
  })

  it('oturumu kapanan bağlantı görevi durdurmaz, görevde bir kez bildirilir', async () => {
    const s = await ready({ Gmail: 'ask' }, { quota: { codex: { h: 0 }, antigravity: { h: 0 } } })
    fs.writeFileSync(path.join(s.dir, 'durum.json'), JSON.stringify({ connectors: [{ ...gmail, status: 'needs-auth' }] }))
    fullTeam(s.agents)
    const task = await s.wait(s.send('@ekip a.js dosyasını düzelt [yaz:a.js=2]').id, 'succeeded', 'failed', 'approval')
    assert.ok(s.calls().filter(c => c.provider === 'claude' && c.args.includes('--input-format')).length > 1)
    assert.deepEqual(s.warnings(task).filter(t => /Gmail/.test(String(t))), ['Gmail bağlanamadı: Claude hesabında yeniden oturum istiyor.'])
  })
})
