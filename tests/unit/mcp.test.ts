import assert from 'node:assert/strict'
import { test } from 'node:test'
import { expand, fingerprint, summarize, toDefinitions } from '../../src/main/mcp/definition.ts'
import { runProcess } from '../../src/main/providers/process.ts'

const one = (server: object) => toDefinitions({ deneme: server })[0]!

test('MCP tanımı: üç aracın yazımı aynı biçime iner', () => {
  const claude = one({ type: 'http', url: 'https://ornek.com/mcp', headers: { 'X-Key': '${ANAHTAR}' } })
  const codex = one({ url: 'https://ornek.com/mcp', http_headers: { A: '1' }, env_http_headers: { B: 'B_DEGISKENI' }, bearer_token_env_var: 'JETON', enabled_tools: ['a', 'b'], disabled_tools: ['b'] })
  const agy = one({ serverUrl: 'https://ornek.com/sse', headers: { C: '2' }, disabledTools: ['x'] })
  assert.deepEqual([claude.url, claude.headers, claude.sse], ['https://ornek.com/mcp', { 'X-Key': '${ANAHTAR}' }, false])
  assert.deepEqual([codex.headers, codex.only, codex.except], [{ A: '1', B: '${B_DEGISKENI}', Authorization: 'Bearer ${JETON}' }, ['a', 'b'], ['b']])
  assert.deepEqual([agy.url, agy.headers, agy.sse, agy.except], ['https://ornek.com/sse', { C: '2' }, true, ['x']])
  const local = one({ command: 'npx', args: ['-y', 'paket'], env: { A: '1' }, env_vars: ['B', { name: 'C' }], cwd: 'D:\\x' })
  assert.deepEqual([local.command, local.args, local.env, local.cwd, local.url], ['npx', ['-y', 'paket'], { A: '1', B: '${B}', C: '${C}' }, 'D:\\x', null])
  assert.deepEqual(toDefinitions({ bos: { type: 'http', url: '' }, bozuk: null }), [])
  assert.deepEqual(toDefinitions(undefined), [])
})

test('ortam değişkeni yalnız bağlanırken dolar; tanımın değişmesi özeti değiştirir', () => {
  process.env.TRIO_DENEME = 'değer'
  assert.equal(expand('a ${TRIO_DENEME} ${TRIO_YOK:-varsayılan} ${TRIO_YOK}.'), 'a değer varsayılan .')
  const base = { command: 'node', args: ['a.mjs'], env: { K: '${TRIO_DENEME}' } }
  const hash = fingerprint(one(base))
  process.env.TRIO_DENEME = 'başka'
  assert.equal(fingerprint(one(base)), hash)
  for (const change of [{ command: 'cmd' }, { args: ['b.mjs'] }, { env: { K: 'x' } }, { cwd: 'C:\\' }]) assert.notEqual(fingerprint(one({ ...base, ...change })), hash)
})

test('gösterilen komut ve adreste anahtar görünmez', () => {
  const shown = (server: object) => summarize(one(server))
  assert.equal(shown({ command: 'cmd', args: ['/c', 'qmd', 'mcp'] }), 'cmd /c qmd mcp')
  assert.equal(shown({ command: 'npx', args: ['-y', '@scope/server-postgres@1.2.3', 'D:\\Projeler\\deneme'] }), 'npx -y @scope/server-postgres@1.2.3 D:\\Projeler\\deneme')
  assert.equal(shown({ url: 'https://ornek.com/mcp?api_key=abc' }), 'https://ornek.com/mcp')
  for (const args of [['--api-key', 'abc'], ['--token=abc'], ['--header', 'Authorization: Bearer abc'], [`sk${'a1'.repeat(20)}`], ['postgres://kisi:abc@sunucu/veri']]) assert.ok(!/abc|a1a1/.test(shown({ command: 'x', args })), args.join(' '))
})

test('kullanıcı kararı beklenirken adımın süresi işlemez', async () => {
  const node = { file: process.execPath, prefix: [] }
  let paused = true
  setTimeout(() => { paused = false }, 700)
  const started = Date.now()
  await assert.rejects(runProcess(node, ['-e', 'setTimeout(()=>{},9000)'], { timeoutMs: 200, paused: () => paused }), { code: 'timeout' })
  assert.ok(Date.now() - started >= 850, 'süre yalnız beklemenin dışında tükenir')
})
