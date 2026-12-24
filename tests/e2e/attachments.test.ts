import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { ask, calls, openApp, openProject, until, type TestApp } from './app.ts'

let t: TestApp
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
before(async () => { t = await openApp(); await openProject(t); fs.writeFileSync(path.join(t.dir, 'not.txt'), 'dışarıdaki not') })
after(async () => { await t.close() })
const chip = (name: string) => t.page.locator('.composer .chip', { hasText: name })
const messages = () => t.page.locator('.message')

test('panodan görsel yapıştırılır, yalnız ekle gönderilir, sonra yeni sohbet boş açılır', async () => {
  const { page } = t
  await page.getByLabel('Mesaj', { exact: true }).evaluate((el, data) => {
    const items = new DataTransfer()
    items.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], 'ekran.png', { type: 'image/png' }))
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: items, bubbles: true, cancelable: true }))
  }, png)
  await chip('ekran.png').waitFor()
  await page.getByRole('button', { name: 'Gönder' }).click()
  const image = page.locator('.message.user img')
  await image.waitFor()
  await until(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
  await page.locator('.message.reply .task-toggle', { hasText: 'Başarılı' }).waitFor()
  assert.match(calls(t).at(-1)!.prompt, /ekler|\.png/)
  await page.locator('.new-chat').click()
  await until(async () => await messages().count() === 0)
  assert.equal(await page.locator('.side-chats .row').count(), 2)
})

test('seçilen ve bırakılan dosya: projedeki yol olarak, dışarıdaki ek olarak eklenir', async () => {
  const { page } = t
  const inside = path.join(t.project, 'src', 'giris.css')
  const outside = path.join(t.dir, 'not.txt')
  await page.locator('input[type=file]').setInputFiles([inside, outside])
  await chip('giris.css').waitFor()
  await chip('not.txt').waitFor()
  await page.getByRole('button', { name: 'giris.css: çıkar' }).click()
  await page.getByRole('button', { name: 'not.txt: çıkar' }).click()
  await until(async () => await page.locator('.composer .chip').count() === 0)

  await page.locator('input[type=file]').setInputFiles([path.join(t.project, '.env')])
  await page.getByText('Gizli dosya eklenemez: .env').waitFor()
  assert.equal(await page.locator('.composer .chip').count(), 0)

  const cdp = await t.app.context().newCDPSession(page)
  const box = (await page.locator('.chat').boundingBox())!
  const data = { items: [], files: [inside, outside], dragOperationsMask: 1 }
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
    await cdp.send('Input.dispatchDragEvent', { type, x: box.x + 60, y: box.y + 60, data })
    if (type === 'dragOver') await page.getByText('Eklemek için bırak').waitFor()
  }
  await chip('giris.css').waitFor()
  await chip('not.txt').waitFor()
  assert.equal(await page.getByText('Eklemek için bırak').count(), 0)
  await ask(t, '@Claude selam')
  await page.locator('.message.reply .task-toggle', { hasText: 'Başarılı' }).waitFor()
  assert.match(calls(t).at(-1)!.prompt, /dışarıdaki not/)
})

test('araç ve model seçilir, göreve o modelle gidilir ve seçim sohbette kalır', async () => {
  const { page } = t
  await page.getByRole('button', { name: /^Kim çalışsın/ }).click()
  await page.getByRole('menuitemradio', { name: 'Codex', exact: true }).click()
  await page.getByRole('button', { name: /^Model/ }).click()
  await page.getByRole('menuitemradio', { name: 'GPT Sahte' }).click()
  const before = calls(t).length
  await ask(t, 'Selam model')
  await until(() => calls(t).length === before + 1)
  assert.equal(calls(t).at(-1)!.provider, 'codex')
  assert.ok(calls(t).at(-1)!.args.includes('gpt-sahte'))
  await page.getByRole('button', { name: 'Model: GPT Sahte' }).waitFor()
  assert.deepEqual(t.errors, [])
})
