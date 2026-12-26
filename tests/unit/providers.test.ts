import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { antigravityDecoder, parseAntigravityUsage } from '../../src/main/providers/antigravity.ts'
import { claudeDecoder, parseClaudeUsage, parseReset } from '../../src/main/providers/claude.ts'
import { codexDecoder, innerCommand, parseCodexLimits, readCodexConfig } from '../../src/main/providers/codex.ts'
import { classify, cleanEnv, runProcess } from '../../src/main/providers/process.ts'
import { Providers } from '../../src/main/providers/registry.ts'
import type { Decoder, RunEvent } from '../../src/main/providers/types.ts'
import { Processes } from '../../src/main/services/processes.ts'
import { core, writeFiles } from '../helpers.ts'

function replay(name: string, make: (cwd: string, emit: (e: RunEvent) => void) => Decoder) {
  const events: RunEvent[] = []
  const decoder = make('C:\\calisma', e => events.push(e))
  for (const line of fs.readFileSync(new URL(`../fixtures/${name}.jsonl`, import.meta.url), 'utf8').split('\n')) if (line) decoder.push(JSON.parse(line))
  return { events, result: decoder.finish(), tools: events.filter(e => e.type === 'tool') }
}

test('Claude kaydı: metin, dosya işlemi, kota ve sonuç', () => {
  const { events, result, tools } = replay('claude-edit', claudeDecoder)
  assert.equal(result.error, null)
  assert.ok(result.text.length > 0)
  assert.ok(result.usage!.output > 0)
  assert.ok(tools.some(t => t.type === 'tool' && t.action === 'edit' && t.status === 'done'))
  assert.ok(events.some(e => e.type === 'quota' && e.rows.length === 2 && e.rows.every(r => r.left >= 0 && r.left <= 100)))
  assert.ok(!JSON.stringify(events).includes('thinking'))
})

test('Codex kaydı: dosya değişikliği ve komut', () => {
  const { result, tools } = replay('codex-edit', codexDecoder)
  assert.equal(result.error, null)
  assert.ok(result.text)
  assert.ok(tools.some(t => t.type === 'tool' && t.action === 'edit' && t.status === 'done' && !t.target.includes(':')))
  assert.ok(replay('codex-denied', codexDecoder).result.text)
  assert.equal(codexDecoder('.', () => {}, 'gpt-x').finish().model, 'gpt-x')
})

test('Antigravity kaydı: araç reddi ve metin', () => {
  const { result, tools } = replay('antigravity-tools', (_, emit) => antigravityDecoder(emit))
  assert.ok(result.text)
  assert.ok(tools.length > 0)
})

test('bilinmeyen olaylar ve hata sonucu', () => {
  const d = claudeDecoder('C:\\c', () => {})
  d.push({ type: 'yepyeni_olay', a: 1 })
  d.push({ type: 'assistant', message: { content: [{ type: 'text', text: 'yarım' }] } })
  d.push({ type: 'result', subtype: 'success', is_error: true, result: "You've hit your session limit · resets 3am" })
  assert.equal(classify(d.finish().error!), 'quota')
  assert.equal(classify('getaddrinfo ENOTFOUND api.anthropic.com'), 'network')
  assert.equal(classify('Not logged in · Please run /login'), 'auth')
})

test('kota ayrıştırıcıları gerçek çıktı biçimiyle', () => {
  const now = new Date(2026, 11, 23, 23, 30)
  const rows = parseClaudeUsage('Current session: 51% used · 1h 33m of 5h · resets Dec 24, 3am (Europe/Istanbul)\nCurrent week (all models): 86% used · day 7 of 7 · resets Dec 24, 8am (Europe/Istanbul)\nCurrent week (Opus): 12.5% used', now)
  assert.deepEqual(rows.map(r => [r.label, r.window, r.left]), [['5 saat', '5h', 49], ['Haftalık', 'week', 14], ['Haftalık · Opus', 'week', 87.5]])
  assert.equal(rows[0]!.resetAt, new Date(2026, 11, 24, 3).getTime())
  assert.equal(parseReset('resets 2:59am', now), new Date(2026, 11, 24, 2, 59).getTime())
  assert.equal(parseReset('resets Jan 2, 1pm', now), new Date(2027, 0, 2, 13).getTime())
  assert.deepEqual(parseCodexLimits({ primary: { usedPercent: 30, windowDurationMins: 300, resetsAt: 10 }, secondary: { usedPercent: 5, windowDurationMins: 10080 } }).map(r => [r.label, r.left, r.resetAt]), [['5 saat', 70, 10000], ['Haftalık', 95, null]])
  const agy = parseAntigravityUsage(JSON.stringify({ command: { data: { groups: [{ name: 'Gemini Models', buckets: [{ window: 'weekly', remaining_fraction: 0.8547, reset_time: '2026-12-28T18:13:05Z' }] }, { name: 'Claude and GPT models', buckets: [{ window: '5h', remaining_fraction: 1 }] }] } } }))
  assert.deepEqual(agy.map(r => [r.group, r.label, r.left]), [['Gemini', 'Haftalık', 85.5], ['Claude ve GPT', '5 saat', 100]])
})

test('ortam temizliği ve komut okunuşu', () => {
  const source = { PATH: 'x', ANTHROPIC_API_KEY: 'a', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 's', CLAUDE_CONFIG_DIR: 'c', OPENAI_BASE_URL: 'u', MY_API_KEY: 'k', ELECTRON_RUN_AS_NODE: '1', CODEX_HOME: 'h' }
  assert.deepEqual(cleanEnv(source), { PATH: 'x', CLAUDE_CONFIG_DIR: 'c', CODEX_HOME: 'h' })
  assert.deepEqual(cleanEnv(source, true), { PATH: 'x', ANTHROPIC_API_KEY: 'a', CLAUDE_CONFIG_DIR: 'c', OPENAI_BASE_URL: 'u', MY_API_KEY: 'k', CODEX_HOME: 'h' }, 'ayar açıksa yalnız oturum değişkenleri ayıklanır')
  assert.equal(innerCommand(`"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command 'Get-Content a.js'`), 'Get-Content a.js')
  assert.deepEqual(readCodexConfig('model = "gpt-x"\n[mcp.a]\nmodel = "b"\n[windows]\nsandbox = "elevated"\n[z]\n'), { model: 'gpt-x', sandbox: 'elevated' })
})

test('süreç: iptal, süre aşımı ve olmayan araç', async () => {
  const node = { file: process.execPath, prefix: [] }
  const sleepy = 'const c=require("child_process").spawn(process.execPath,["-e","setTimeout(()=>{},60000)"]);console.log(c.pid);setTimeout(()=>{},60000)'
  const abort = new AbortController()
  let child = 0
  await assert.rejects(runProcess(node, ['-e', sleepy], { signal: abort.signal, timeoutMs: 20_000, onLine: line => { child = Number(line); abort.abort() } }), { code: 'cancelled' })
  await new Promise(r => setTimeout(r, 700))
  assert.throws(() => process.kill(child, 0), 'alt süreç de kapanmalı')
  await assert.rejects(runProcess(node, ['-e', 'setTimeout(()=>{},9000)'], { timeoutMs: 200 }), { code: 'timeout' })
  await assert.rejects(runProcess({ file: 'C:\\yok\\arac.exe', prefix: [] }, [], { timeoutMs: 1000 }), { code: 'missing' })
})

test('araçlar ve komutlar, başlattıkları süreçlerle birlikte düşük öncelikte çalışır', async () => {
  const low = os.constants.priority.PRIORITY_BELOW_NORMAL
  const show = 'console.log(require("os").getPriority())'
  const nested = `setTimeout(()=>{${show};require("child_process").spawnSync(process.execPath,["-e",${JSON.stringify(show)}],{stdio:"inherit"})},200)`
  const tool = await runProcess({ file: process.execPath, prefix: [] }, ['-e', nested], { timeoutMs: 20_000 })
  assert.deepEqual(tool.stdout.trim().split(/\s+/).map(Number), [low, low])
  const t = core()
  writeFiles(t.root, { 'x.cjs': nested })
  const command = await new Processes(t.bus).run({ projectId: 'p', taskId: null, command: 'node x.cjs', cwd: t.root }).done
  assert.deepEqual(command.output.trim().split(/\s+/).map(Number), [low, low])
})

test('bilinen yerde olmayan araç PATH üzerinden bulunur', () => {
  const t = core()
  const old = { LOCALAPPDATA: process.env.LOCALAPPDATA, APPDATA: process.env.APPDATA, PATH: process.env.PATH }
  try {
    process.env.LOCALAPPDATA = process.env.APPDATA = path.join(t.dir, 'yok')
    const providers = new Providers(t.db, t.bus, t.settings)
    process.env.PATH = [path.join(t.dir, 'bos'), t.dir].join(path.delimiter)
    assert.equal(providers.command('antigravity'), null)
    fs.writeFileSync(path.join(t.dir, 'agy.exe'), '')
    assert.equal(providers.command('antigravity')!.file, path.join(t.dir, 'agy.exe'))
    // npm kurulumu: exe yok, .cmd sarmalayıcısı var. Sarmalayıcı kabuksuz açılamaz; gösterdiği dosya açılır.
    assert.equal(providers.command('codex'), null)
    const script = path.join(t.dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
    const wrapper = '@ECHO off\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n)\r\n"%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n'
    fs.writeFileSync(path.join(t.dir, 'codex.cmd'), wrapper)
    assert.equal(providers.command('codex'), null, 'kaldırılmış paketin sarmalayıcısı kurulu sayılmaz')
    fs.mkdirSync(path.dirname(script), { recursive: true })
    fs.writeFileSync(script, '')
    assert.deepEqual(providers.command('codex'), { file: 'node', prefix: [script], apiKeys: false })
    assert.equal(providers.list().find(p => p.id === 'codex')!.path, script)
    t.settings.set('providers.codex.path', path.join(t.dir, 'codex.cmd'))
    assert.deepEqual(providers.command('codex'), { file: 'node', prefix: [script], apiKeys: false }, 'elle yazılan .cmd de açılır')
    t.settings.set('providers.codex.path', path.join(t.dir, 'yok.exe'))
    assert.equal(providers.command('codex'), null, 'elle yazılan yol yanlışsa başka kuruluma kayılmaz')
  } finally { Object.assign(process.env, old) }
})
