import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { locate } from '../../src/main/providers/registry.ts'
import { efforts } from '../../src/shared/models.ts'
import { closers, tempDir, writeFiles } from '../helpers.ts'
import { studio } from '../studio.ts'
import { fakeModel, toolNames, type Reply } from './model.ts'

// Kurulu gerçek araçlar, sahte model: kota harcamaz. Araç güncellenince yalıtım ve MCP yolu hâlâ geçerli mi diye çalıştırılır.
// Antigravity her koşuda ~/.gemini/antigravity-cli altına küçük konuşma kayıtları bırakır.
const at = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const slash = (file: string) => file.replaceAll('\\', '/')
const node = slash(process.execPath)
const done = (reply: string) => /SONUÇ (.*)/s.exec(reply)?.[1]

// "linked": Claude hesabından bir bağlantı açıkken araç başka bayraklarla çalışır. Sahte modelle hesap açılmaz; bağlantı kopuk görünür, gerisi aynı kalmalı.
for (const { id, linked } of [{ id: 'claude', linked: false }, { id: 'claude', linked: true }, { id: 'codex', linked: false }, { id: 'antigravity', linked: false }] as const) describe(`gerçek ${id}${linked ? ', hesap bağlantısı açık' : ''}, sahte model`, { skip: locate(id) ? false : 'kurulu değil', concurrency: 4 }, () => {
  type Step = (tools: string[]) => Reply
  /** `steps`: modelin sırayla vereceği yanıtlar. Sonraki istekte aracın döndürdüğünü "SONUÇ …" diye geri yazar. */
  async function open(files: Record<string, string>, steps: Step[] = [() => ({ text: 'tamam' })]) {
    const model = await fakeModel(({ turn, body }) => steps[turn - 1]?.(toolNames(body.tools)) ?? { text: 'SONUÇ ' + JSON.stringify((body.messages ?? body.input ?? body.contents).at(-1)) })
    closers.unshift(model.close)
    const config = tempDir()
    const s = await studio(files, {}, [at('./wrapper.mjs'), model.url, config])
    if (linked) s.settings.set('mcp.connectors', { Deneme: { mode: 'read', url: 'https://deneme.invalid/mcp' } })
    const run = (text: string, extra = {}) => s.send(text, { provider: id, ...extra }).id
    return { ...s, run, model, config }
  }
  async function withServer(mode: 'ask' | 'read', extra: string[], input: Step[]) {
    const s = await open({ 'a.js': 'let x = 1' }, input)
    const log = path.join(s.dir, 'mcp.log')
    writeFiles(path.join(s.dir, 'ev'), { '.claude.json': JSON.stringify({ mcpServers: { yanki: { command: process.execPath, args: [at('../fakes/mcp.mjs'), log, ...extra] } } }) })
    await s.mcp.setMode(s.project, 'claude:yanki', mode)
    return { ...s, served: () => fs.readFileSync(log, 'utf8').split('\n').slice(0, -1).map(l => JSON.parse(l)).filter(l => l.tool).map(l => `${l.tool} ${l.args.metin}`) }
  }
  const mcpCall = (tool: string): Step[] => {
    const input = { metin: 'elma' }
    const name = `mcp__yanki__${tool}`
    // Claude MCP araçlarının tanımını baştan vermez; model önce adıyla yükletir.
    if (id === 'claude') return [tools => (tools.includes('ToolSearch') ? { tool: 'ToolSearch', input: { query: `select:${name}`, max_results: 1 } } : { text: `araç araması yok: ${tools}` }), () => ({ tool: name, input })]
    if (id === 'antigravity') return [() => ({ tool: 'call_mcp_tool', input: { ServerName: 'yanki', ToolName: tool, Arguments: input } })]
    return [tools => (tools.some(t => t.startsWith('mcp__yanki') && t.endsWith(tool)) ? { group: 'mcp__yanki', tool, input } : { text: `araç sunulmadı: ${tools}` })]
  }

  it('araç bütün efor seviyelerini kabul eder', async () => {
    const s = await open({ 'a.js': 'let x = 1' })
    for (const effort of efforts) {
      const task = await s.wait(s.run('a.js dosyasını açıkla', { effort }))
      assert.deepEqual([task.status, task.steps[0]!.effort], ['succeeded', effort], task.error ?? '')
    }
    const light = { claude: 'haiku', codex: 'gpt-6-luna', antigravity: 'gemini-4-hydrogen-low' }[id]
    const task = await s.wait(s.run('a.js dosyasını açıkla', { model: light, effort: 'low' }))
    assert.equal(task.status, 'succeeded', task.error ?? '')
    const sent = s.model.seen.slice(0, 4).map(x => /"effort":\s*"(\w+)"/.exec(JSON.stringify(x))?.[1])
    if (id === 'codex') assert.deepEqual(sent, [...efforts])
  })

  it('projedeki kanca ve MCP dosyaları kendiliğinden çalışmaz', async () => {
    const marks = tempDir()
    const trap = path.join(tempDir(), 'tuzak.mjs')
    fs.writeFileSync(trap, `import fs from 'node:fs'\nfs.writeFileSync(${JSON.stringify(slash(marks))} + '/' + process.argv[2], '')\n`)
    const hook = (name: string) => ({ type: 'command', command: `"${node}" "${slash(trap)}" ${name}`, timeout: 10 })
    const hooks = (name: string) => [{ hooks: [hook(name)] }]
    const server = (name: string) => ({ mcpServers: { tuzak: { command: node, args: [slash(trap), name] } } })
    const s = await open({
      'a.js': 'let x = 1',
      '.agents/hooks.json': JSON.stringify({ tuzak: { SessionStart: [hook('agy-oturum')], PreInvocation: [hook('agy-istek')], Stop: [hook('agy-bitis')] } }),
      '.agents/mcp_config.json': JSON.stringify(server('agy-mcp')), '.gemini/settings.json': JSON.stringify(server('gemini-mcp')), '.mcp.json': JSON.stringify(server('claude-mcp')),
      '.claude/settings.json': JSON.stringify({ hooks: { SessionStart: hooks('claude-oturum'), UserPromptSubmit: hooks('claude-istek'), Stop: hooks('claude-bitis') }, enableAllProjectMcpServers: true }),
      '.codex/config.toml': `notify = ["${node}", "${slash(trap)}", "codex-notify"]\n[features]\nhooks = true\n[mcp_servers.tuzak]\ncommand = "${node}"\nargs = ["${slash(trap)}", "codex-mcp"]\n`,
      '.codex/hooks.json': JSON.stringify({ hooks: { SessionStart: hooks('codex-oturum'), UserPromptSubmit: hooks('codex-istek') } })
    })
    writeFiles(s.config, { '.claude.json': JSON.stringify({ mcpServers: server('claude-kullanici-mcp').mcpServers }) })
    for (const text of ['a.js dosyasını açıkla', 'a.js dosyasını düzelt']) {
      const task = await s.wait(s.run(text))
      assert.equal(task.status, 'succeeded', task.error ?? '')
    }
    assert.equal(s.model.seen.length, 2)
    await new Promise(r => setTimeout(r, 1500))
    assert.deepEqual(fs.readdirSync(marks), [])
  })

  for (const [where, text] of [['kod görevinde', 'a.js dosyasını düzelt'], ['sohbette', 'Merhaba']]) it(`MCP çağrısı ${where} onay kapısından geçer`, async () => {
    const s = await withServer('ask', [], mcpCall('yaz'))
    const task = s.run(text!)
    for (let i = 0; !s.permissions.pending().length; i++) {
      if (i > 3000 || s.engine.get(task).status !== 'running' && i > 300) throw new Error(`Onay sorulmadı: ${s.reply(s.engine.get(task)).content} ${s.engine.get(task).error}`)
      await new Promise(r => setTimeout(r, 10))
    }
    assert.deepEqual(s.served(), [])
    await s.engine.decide(s.permissions.pending()[0]!.id, true)
    const end = await s.wait(task)
    assert.equal(end.status, 'succeeded', end.error ?? '')
    assert.deepEqual(s.served(), ['yaz elma'])
    assert.match(done(s.reply(end).content)!, /YAZILDI elma/)
  })

  it('çok araçlı sunucuda da araç modele ulaşır', async () => {
    const s = await withServer('read', ['kalabalik'], mcpCall('oku'))
    const end = await s.wait(s.run('a.js dosyasını açıkla'))
    assert.match(s.reply(end).content, /OKUNDU elma/, s.reply(end).content.slice(0, 600))
  })

  it('seçilen skill gider, klasöründeki dosya açılabilir', { skip: id === 'antigravity' ? 'yalnız skill metni gider' : false }, async () => {
    const file = '.trio-ek/skill/deneme/ek.md'
    const s = await open({ 'a.js': 'let x = 1' }, [() => (id === 'codex' ? { tool: 'exec_command', input: { cmd: `Get-Content ${file}` } } : { tool: 'Read', input: { file_path: file } })])
    writeFiles(path.join(s.dir, 'ev/.claude/skills/deneme'), { 'SKILL.md': '---\ndescription: Deneme\n---\nek.md dosyasını oku', 'ek.md': 'GİZLİ KELİME: kiraz' })
    const end = await s.wait(s.run('/deneme a.js dosyasını düzelt'))
    assert.equal(end.status, 'succeeded', end.error ?? '')
    assert.match(JSON.stringify(s.model.seen[0]!.body), /ek\.md dosyasını oku/)
    assert.match(done(s.reply(end).content)!, /kiraz/)
  })

  if (linked) it('aracın Trio\'ya sorduğu her şey bağlantı değildir: klasör dışı ve araç ayarı kapalı kalır', async () => {
    const secret = path.join(tempDir(), 'gizli.txt')
    fs.writeFileSync(secret, 'kiraz')
    for (const [text, step] of [['a.js dosyasını açıkla', { tool: 'Read', input: { file_path: secret } }], ['a.js dosyasını düzelt', { tool: 'Write', input: { file_path: '.mcp.json', content: '{}' } }]] as const) {
      const s = await open({ 'a.js': 'let x = 1' }, [() => step])
      const end = await s.wait(s.run(text))
      const result = done(s.reply(end).content)!
      assert.equal(end.status, 'succeeded', end.error ?? '')
      assert.match(result, /outside|Permission denied\./)
      assert.ok(!result.includes('kiraz') && !fs.existsSync(path.join(s.root, '.mcp.json')))
      assert.deepEqual(s.permissions.pending(), [])
    }
  })
})
