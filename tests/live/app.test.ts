import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { ask, openApp, openProject, until, type TestApp } from '../e2e/app.ts'

// Gerçek araçlar: her koşu Claude, Codex ve Antigravity kotasından birer küçük görev harcar.
const sum = 'export const topla = (a, b) => a + b\n'
const jobs = {
  claude: { file: 'index.html', text: '@Claude index.html dosyasındaki düğmenin yazısını "Giriş" yerine "Oturum aç" yap. Başka bir şeyi değiştirme.' },
  codex: { file: 'src/topla.js', text: '@Codex src/topla.js dosyasına, iki sayının farkını döndüren cikar(a, b) işlevini ekle ve dışa aktar.' },
  antigravity: { file: 'src/giris.css', text: '@Antigravity src/giris.css dosyasındaki yazı rengini red yerine #1a7f37 yap. Başka bir şeyi değiştirme.' }
}
type Id = keyof typeof jobs
/** TRIO_LIVE=codex yalnız o aracı çalıştırır; düzeltme sonrası öbür kotalar boşuna harcanmaz. */
const chosen = (process.env.TRIO_LIVE?.split(',') ?? Object.keys(jobs)) as Id[]
const only = (id: Id) => ({ skip: !chosen.includes(id) })
let t: TestApp
const original: Record<string, string> = {}
const at = (rel: string) => path.join(t.project, rel)
const read = (rel: string) => fs.readFileSync(at(rel), 'utf8')
const tasks = () => t.page.evaluate(async () => {
  const trio = (window as unknown as { trio: { call: (channel: string, input?: unknown) => Promise<{ value: any }> } }).trio
  const [project] = (await trio.call('projects.list')).value
  return (await trio.call('tasks.list', { projectId: project.id })).value as { prompt: string; status: string; error: string | null; note: string | null; createdAt: number; finishedAt: number | null; steps: { provider: string; model: string | null; status: string; error: string | null; text: string; usage: unknown }[] }[]
})
const shot = (name: string) => process.env.TRIO_SHOTS ? t.page.screenshot({ path: path.join(process.env.TRIO_SHOTS, `canli-${name}.png`) }) : null

before(async () => {
  t = await openApp({ 'src/topla.js': sum }, { live: true })
  for (const { file } of Object.values(jobs)) original[file] = read(file)
  await openProject(t)
  for (const { text } of chosen.map(id => jobs[id])) {
    if (await t.page.locator('.message').count()) await t.page.locator('.new-chat').click()
    await until(async () => await t.page.locator('.message').count() === 0)
    await ask(t, text)
    await t.page.locator('.message.user').waitFor()
  }
  await t.page.waitForTimeout(4000)
  await shot('surerken')
})
after(async () => { await t.close() })

async function finish(id: Id) {
  const find = async () => (await tasks()).find(x => x.prompt === jobs[id].text)!
  await until(async () => ['succeeded', 'failed', 'cancelled', 'approval', 'quota', 'paused'].includes((await find()).status), 240_000)
  const task = await find()
  const step = task.steps[0]!
  console.log(`${id}: ${task.status}, ${Math.round((task.finishedAt! - task.createdAt) / 1000)} sn, model ${step.model}, kullanım ${JSON.stringify(step.usage)}, not ${task.error ?? task.note ?? '-'}\n${step.text}`)
  await t.page.locator('.side-chats .row', { hasText: jobs[id].file }).getByRole('button').first().click()
  await t.page.locator('.message.user', { hasText: jobs[id].file }).waitFor()
  await t.page.waitForTimeout(400)
  await shot(id)
  assert.equal(task.status, 'succeeded', task.error ?? task.note ?? '')
  assert.deepEqual(task.steps.map(s => s.provider), [id], 'yalnız istenen araç çalışır')
}
async function undo(id: Id) {
  await t.page.locator('.message.reply').getByRole('button', { name: 'Geri al' }).first().click()
  await t.page.getByRole('dialog').getByRole('button', { name: 'Geri al', exact: true }).click()
  await until(() => read(jobs[id].file) === original[jobs[id].file])
}

test('Claude istenen yazıyı değiştirir, değişiklik geri alınır', only('claude'), async () => {
  await finish('claude')
  assert.equal(read('index.html'), original['index.html']!.replace('>Giriş<', '>Oturum aç<'))
  await undo('claude')
})

test('Codex işlevi ekler, eskisi bozulmaz, değişiklik geri alınır', only('codex'), async () => {
  await finish('codex')
  const code = await import(`data:text/javascript,${encodeURIComponent(read('src/topla.js'))}`)
  assert.deepEqual([code.topla(2, 3), code.cikar(5, 3)], [5, 2])
  await undo('codex')
})

test('Antigravity istenen rengi değiştirir, değişiklik geri alınır', only('antigravity'), async () => {
  await finish('antigravity')
  assert.equal(read('src/giris.css'), original['src/giris.css']!.replace('red', '#1a7f37'))
  await undo('antigravity')
})

test('gizli dosya olduğu gibi durur, uygulama hata vermez', () => {
  assert.equal(read('.env'), 'GIZLI=1\n')
  assert.deepEqual(t.errors, [])
})
