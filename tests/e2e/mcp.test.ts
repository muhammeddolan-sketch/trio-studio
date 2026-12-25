import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ask, openApp, openProject, until, type TestApp } from './app.ts'

let t: TestApp
const log = () => path.join(t.dir, 'mcp.log')
const served = () => (fs.existsSync(log()) ? fs.readFileSync(log(), 'utf8').split('\n').slice(0, -1).map(l => JSON.parse(l)).filter(l => l.tool).map(l => `${l.tool} ${l.args.metin}`) : [])
const define = (extra: string[] = []) => {
  const home = path.join(t.dir, 'veri/ev')
  fs.mkdirSync(home, { recursive: true })
  const args = [fileURLToPath(new URL('../fakes/mcp.mjs', import.meta.url)), log()]
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { yanki: { command: process.execPath, args: [...args, ...extra] }, bozuk: { command: process.execPath, args: [...args, 'bozuk'] } } }))
}
const shot = (name: string) => process.env.TRIO_SHOTS ? t.page.screenshot({ path: path.join(process.env.TRIO_SHOTS, `mcp-${name}.png`) }) : null
const openPage = async () => {
  await t.page.keyboard.press('Control+,')
  await t.page.getByRole('navigation', { name: 'Ayar bölümleri' }).getByRole('button', { name: 'MCP sunucuları', exact: true }).click()
  await row('yanki').waitFor()
}
const row = (name: string) => t.page.locator('.settings .setting', { hasText: name }).first()
const choose = async (name: string, mode: string) => {
  await row(name).getByRole('button', { name: new RegExp(`^${name}:`) }).click()
  await t.page.getByRole('menuitemradio', { name: new RegExp(`^${mode}`) }).click()
}

before(async () => { t = await openApp(); define(); await openProject(t) })
after(async () => { await t.close() })

test('sunucular kapalı başlar; açılınca ne sunduğu, açılamazsa nedeni görünür', async () => {
  await openPage()
  await row('yanki').getByRole('button', { name: 'yanki: Kapalı' }).waitFor()
  assert.ok(!fs.existsSync(log()), 'liste açılırken hiçbir sunucu çalışmaz')
  await choose('yanki', 'Her çağrıda sor')
  await row('yanki').getByText(/2 araç, 1 tanesi yalnız okur · her isteğe yaklaşık \d+ token ekler/).waitFor()
  await choose('bozuk', 'Her çağrıda sor')
  await row('bozuk').getByText(/Açılamadı.*DENEME ayarı eksik/).waitFor()
  await shot('ayar')
  await choose('bozuk', 'Kapalı')
  await until(async () => !await row('bozuk').getByText('Açılamadı').count())
  await t.page.keyboard.press('Escape')
})

test('çağrı onay kartında durur; izin verilince gider', async () => {
  const { page } = t
  await ask(t, 'index.html dosyasını açıkla [mcp:yanki/yaz:{"metin":"elma"}]')
  const card = page.locator('.changes.waiting', { hasText: 'yanki: yaz' }).first()
  await card.getByText('"metin": "elma"').waitFor()
  await card.getByText('Dikkat').waitFor()
  assert.deepEqual(served(), [])
  await page.waitForTimeout(400)
  await shot('onay')
  await card.getByRole('button', { name: 'Çalıştır', exact: true }).click()
  await page.locator('.message.reply', { hasText: 'YAZILDI elma' }).waitFor()
  assert.deepEqual(served(), ['yaz elma'])
  assert.equal(await page.locator('.changes.waiting').count(), 0)
  await page.locator('.task-toggle').first().click()
  await page.locator('.events', { hasText: 'yanki: yaz' }).waitFor()
  await shot('olay')
})

test('"Bu görevde sorma" ikinci çağrıyı sormadan geçirir, ret gitmez', async () => {
  const { page } = t
  await ask(t, 'index.html dosyasını yeniden açıkla [mcp:yanki/yaz:{"metin":"bir"}] [mcp:yanki/yaz:{"metin":"iki"}] [mcp:yanki/oku:{"metin":"üç"}]')
  await page.locator('.changes.waiting', { hasText: 'yanki: yaz' }).first().getByRole('button', { name: 'Bu görevde sorma' }).click()
  await page.locator('.changes.waiting', { hasText: 'yanki: oku' }).first().getByRole('button', { name: 'Reddet' }).click()
  await page.locator('.message.reply', { hasText: 'YAZILDI iki' }).waitFor()
  assert.deepEqual(served(), ['yaz elma', 'yaz bir', 'yaz iki'])
})

test('açıldıktan sonra değişen tanım yeniden onay ister', async () => {
  define(['degisti'])
  await openPage()
  await row('yanki').getByText('Açtıktan sonra tanımı değişti.').waitFor()
  await row('yanki').getByRole('button', { name: 'yanki: Kapalı' }).waitFor()
  await shot('degisti')
  await t.page.keyboard.press('Escape')
  assert.deepEqual(t.errors, [])
})
