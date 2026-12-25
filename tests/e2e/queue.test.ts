import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { ask, calls, openApp, openProject, until, type TestApp } from './app.ts'

let t: TestApp
before(async () => { t = await openApp(); await openProject(t); await t.page.getByRole('tab', { name: /^Görevler/ }).click() })
after(async () => { await t.close() })
const row = (title: string) => t.page.locator('.task-row', { hasText: title })
const order = async () => (await t.page.locator('.task-row').allInnerTexts()).map(x => x.match(/iş (bir|iki|üç)/)?.[1]).filter(Boolean).join(' ')
const menu = async (title: string, item: string) => {
  await row(title).getByRole('button', { name: /işlemler/ }).click()
  await t.page.getByRole('menuitem', { name: item, exact: true }).click()
}

test('sıradaki görev sürüklenir, öne alınır, duraklatılır, iptal edilir ve yeniden denenir', async () => {
  const { page } = t
  // Aşağıda iptal edilene dek sürmeli: yavaş bilgisayarda erken biterse sıra kendiliğinden ilerler.
  await ask(t, 'Selam iş bir [bekle:120000]')
  await row('iş bir').getByText('Çalışıyor').waitFor()
  await page.getByLabel('Mesaj', { exact: true }).fill('Selam iş iki')
  await page.getByRole('button', { name: 'Sıraya ekle' }).click()
  await row('iş iki').waitFor()
  await ask(t, 'Selam iş üç')
  await row('iş üç').waitFor()
  assert.equal(await order(), 'bir iki üç')
  await row('iş üç').dragTo(row('iş iki'))
  await until(async () => await order() === 'bir üç iki')
  await menu('iş iki', 'En öne al')
  await until(async () => await order() === 'bir iki üç')
  await menu('iş iki', 'Duraklat')
  await row('iş iki').getByText('Duraklatıldı').waitFor()
  await menu('iş üç', 'İptal et')
  await row('iş üç').getByText('İptal edildi').waitFor()
  await menu('iş üç', 'Yeniden dene')
  await row('iş üç').getByText('Bekliyor').waitFor()
  await menu('iş bir', 'İptal et')
  await row('iş üç').getByText('Başarılı').waitFor()
  await row('iş iki').getByText('Duraklatıldı').waitFor()
  await menu('iş iki', 'Sürdür')
  await row('iş iki').getByText('Başarılı').waitFor()
  assert.deepEqual(calls(t).map(c => c.prompt.match(/iş (bir|iki|üç)(?![\s\S]*iş (bir|iki|üç))/)?.[1]), ['bir', 'üç', 'iki'])
})

test('başarısız görev Hatalar sekmesinde durur ve oradan yeniden denenir', async () => {
  const { page } = t
  await ask(t, '@Claude selam [hata:claude:unknown]')
  await page.locator('.notice.bad').waitFor()
  await page.keyboard.press('Control+j')
  await page.getByRole('tab', { name: /^Hatalar/ }).click()
  const before = calls(t).length
  await page.locator('section.bottom').getByRole('button', { name: 'Yeniden dene' }).click()
  await until(() => calls(t).length === before + 1)
  await page.locator('section.bottom').getByRole('button', { name: 'Yeniden dene' }).waitFor()
  await page.keyboard.press('Control+j')
})

test('görev sürerken kapatma sorar; kapanan görev açılışta sürdürülür', async () => {
  await t.page.locator('.new-chat').click()
  await ask(t, 'Selam yarım [bekle:3000]')
  await row('yarım').getByText('Çalışıyor').waitFor()
  await t.app.evaluate(({ dialog, BrowserWindow }) => {
    dialog.showMessageBox = async () => { Object.assign(globalThis, { soruldu: true }); return { response: 0, checkboxChecked: false } }
    BrowserWindow.getAllWindows()[0]!.close()
  })
  await until(() => t.app.evaluate(() => 'soruldu' in globalThis))
  assert.equal(await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1, 'vazgeçince pencere kalır')
  await t.app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }) })
  await t.restart()
  await t.page.getByText('Uygulama görev sürerken kapandı').waitFor()
  await t.page.getByRole('button', { name: 'Sürdür' }).click()
  await t.page.locator('.task-toggle', { hasText: 'Başarılı' }).waitFor()
  assert.deepEqual(t.errors, [])
})
