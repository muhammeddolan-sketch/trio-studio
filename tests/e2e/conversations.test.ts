import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { ask, calls, openApp, openProject, until, type TestApp } from './app.ts'

let t: TestApp
before(async () => { t = await openApp(); await openProject(t) })
after(async () => { await t.close() })
const rows = () => t.page.locator('.side-chats .row')
const answered = () => t.page.locator('.message.reply .task-toggle', { hasText: 'Başarılı' }).first().waitFor()
const menu = async (title: string, item: string) => {
  await t.page.getByRole('button', { name: `${title}: işlemler` }).click()
  await t.page.getByRole('menuitem', { name: item, exact: true }).click()
}
const confirm = (action: string) => t.page.getByRole('dialog').last().getByRole('button', { name: action, exact: true }).click()

test('sohbet adlandırılır, sabitlenir ve içeriğiyle aranır', async () => {
  const { page } = t
  await ask(t, 'Merhaba')
  await answered()
  await menu('Merhaba', 'Yeniden adlandır')
  await page.getByLabel('Başlık').fill('Karşılama')
  await page.keyboard.press('Enter')
  await rows().filter({ hasText: 'Karşılama' }).waitFor()
  await page.locator('.new-chat').click()
  await ask(t, 'Selam zürafa')
  await answered()
  await until(async () => (await rows().first().innerText()).includes('Selam zürafa'))
  await menu('Karşılama', 'Sabitle')
  await until(async () => (await rows().first().innerText()).includes('Karşılama'))
  const search = page.getByLabel('Sohbetlerde ara')
  await search.fill('zürafa')
  await page.locator('.hit', { hasText: 'zürafa' }).waitFor()
  assert.equal(await rows().count(), 1)
  await search.fill('asistanı yanıtı')
  await page.locator('.hit', { hasText: 'Karşılama' }).click()
  await page.locator('.message.user', { hasText: 'Merhaba' }).waitFor()
  await search.fill('')
})

test('sohbet dışa aktarılır, arşivlenir, geri yüklenir ve silinir', async () => {
  const { page } = t
  const file = path.join(t.dir, 'sohbet.md')
  await t.app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }) }, file)
  await menu('Karşılama', 'Dışa aktar')
  await until(() => fs.existsSync(file))
  assert.match(fs.readFileSync(file, 'utf8'), /Merhaba[\s\S]*yanıtı/)
  await menu('Karşılama', 'Arşivle')
  await page.getByRole('button', { name: 'Arşiv (1)' }).click()
  await menu('Karşılama', 'Arşivden çıkar')
  await until(async () => await rows().count() === 2)
  await menu('Karşılama', 'Sil')
  await confirm('Sil')
  await until(async () => await rows().count() === 1)
  assert.match(await rows().first().innerText(), /zürafa/)
})

test('mesajdan sohbet dallanır, yanıt yenilenir, mesaj silinir', async () => {
  const { page } = t
  await page.locator('.message.user', { hasText: 'Selam zürafa' }).waitFor()
  await page.locator('.message.user').getByRole('button', { name: 'Buradan yeni sohbet' }).click()
  await until(async () => await rows().count() === 2)
  await until(async () => await page.locator('.message').count() === 1)
  await rows().filter({ hasText: 'Selam zürafa' }).last().getByRole('button').first().click()
  await until(async () => await page.locator('.message').count() === 2)
  const before = calls(t).length
  await page.locator('.message.reply').getByRole('button', { name: 'Yeniden yanıtla' }).click()
  await until(() => calls(t).length === before + 1)
  await answered()
  assert.equal(await page.locator('.message.reply').count(), 1)
  await page.locator('.message.reply').getByRole('button', { name: 'Sil' }).click()
  await confirm('Sil')
  await until(async () => await page.locator('.message').count() === 1)
  assert.deepEqual(t.errors, [])
})
