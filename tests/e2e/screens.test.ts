import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { openApp, openProject, type TestApp } from './app.ts'

let t: TestApp
before(async () => { t = await openApp({ 'src/uzun.ts': Array.from({ length: 300 }, (_, i) => (i === 249 ? 'export function derindekiIslev() {}' : `// satır ${i + 1}`)).join('\n') }); await openProject(t) })
after(async () => { await t.close() })
const dialogs = () => t.page.locator('dialog[open]').count()

test('kısayollar panelleri ve pencereleri açar, Esc kapatır', async () => {
  const { page } = t
  await page.keyboard.press('Control+b')
  await page.locator('aside.left').waitFor({ state: 'detached' })
  await page.keyboard.press('Control+b')
  await page.locator('aside.left').waitFor()
  await page.keyboard.press('Control+j')
  await page.getByRole('tab', { name: 'Terminal' }).click()
  await page.getByRole('button', { name: 'Terminal aç' }).click()
  await page.locator('.xterm').waitFor()
  await page.keyboard.press('Control+j')
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox', { name: 'Ara' }).fill('giris.css')
  await page.getByRole('option', { name: /giris\.css/ }).waitFor()
  await page.keyboard.press('Enter')
  await page.getByRole('region', { name: 'src/giris.css' }).locator('.view-line').first().waitFor()
  await page.keyboard.press('Control+w')
  await page.locator('.center-tabs').waitFor({ state: 'detached' })
  await page.keyboard.press('Control+,')
  await page.getByRole('heading', { name: 'Ayarlar' }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await dialogs(), 0)
})

test('menü kendi düğmesiyle kapanır, seçimden hemen sonra yeniden açılır', async () => {
  const { page } = t
  const who = page.getByRole('button', { name: /^Kim çalışsın/ })
  const menu = page.getByRole('menu')
  await who.click()
  await menu.waitFor()
  await who.click()
  await page.waitForTimeout(100)
  assert.equal(await menu.count(), 0)
  for (const name of ['Claude', 'Otomatik']) {
    await who.click()
    await page.getByRole('menuitemradio', { name }).first().click()
  }
  assert.match(await who.innerText(), /Otomatik/)
})

test('simge araması dosyayı o satırda açar', async () => {
  const { page } = t
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox', { name: 'Ara' }).fill('derindeki')
  await page.getByRole('option', { name: /derindekiIslev/ }).click()
  const band = page.locator('.line-mark')
  await band.waitFor()
  const view = (await page.locator('.editor-host').boundingBox())!
  const [mark, line] = [(await band.boundingBox())!, (await page.locator('.view-line', { hasText: 'derindekiIslev' }).boundingBox())!]
  assert.ok(mark.y > view.y && mark.y + mark.height < view.y + view.height, 'satır görünür')
  assert.ok(Math.abs(mark.y + mark.height / 2 - line.y - line.height / 2) <= 2, `bant satırın üstünde: ${mark.y} ${line.y}`)
  await page.keyboard.press('Control+w')
})

test('gizli dosya açılmaz ve eklenemez', async () => {
  await t.page.getByRole('button', { name: '.env', exact: true }).click()
  await t.page.getByText('Gizli dosya.').waitFor()
  assert.equal(await dialogs(), 0)
  assert.equal(await t.page.getByRole('checkbox', { name: /\.env/ }).count(), 0)
})

test('dosya ağacı oluşturma, adlandırma ve dış değişikliği gösterir', async () => {
  const { page } = t
  await page.getByRole('button', { name: 'Dosya işlemleri' }).click()
  await page.getByRole('menuitem', { name: 'Yeni dosya' }).click()
  await page.getByLabel('Ad', { exact: true }).fill('not.txt')
  await page.keyboard.press('Enter')
  const row = page.getByRole('button', { name: 'not.txt', exact: true })
  await row.waitFor()
  await row.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Yeniden adlandır' }).click()
  await page.getByLabel('Yeni ad').fill('notlar.txt')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'notlar.txt', exact: true }).waitFor()
  assert.ok(fs.existsSync(path.join(t.project, 'notlar.txt')))
  fs.writeFileSync(path.join(t.project, 'disaridan.md'), '# x')
  await page.getByRole('button', { name: 'disaridan.md', exact: true }).waitFor({ timeout: 10_000 })
})

test('uzman oluşturulur, @ ile seçilir ve silinir', async () => {
  const { page } = t
  await page.getByRole('button', { name: 'Uzmanları düzenle' }).click()
  await page.getByRole('button', { name: 'Yeni uzman' }).click()
  await page.getByLabel('Ad', { exact: true }).fill('Çeviri Uzmanı')
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await page.getByRole('button', { name: 'Çeviri Uzmanı: işlemler' }).waitFor()
  await page.keyboard.press('Escape')
  const input = page.getByLabel('Mesaj', { exact: true })
  await input.click()
  await input.pressSequentially('@çev')
  await page.getByRole('option', { name: /Çeviri Uzmanı/ }).waitFor()
  await page.keyboard.press('Tab')
  assert.equal(await input.inputValue(), '@ceviri-uzmani ')
  await input.fill('')
  await page.getByRole('button', { name: 'Uzmanları düzenle' }).click()
  await page.getByRole('button', { name: 'Çeviri Uzmanı: işlemler' }).click()
  await page.getByRole('menuitem', { name: 'Sil' }).click()
  await page.getByRole('dialog').last().getByRole('button', { name: 'Sil', exact: true }).click()
  await page.getByRole('button', { name: 'Çeviri Uzmanı: işlemler' }).waitFor({ state: 'detached' })
  await page.keyboard.press('Escape')
})

test('hafıza kaydı eklenir, aranır ve kapatılır', async () => {
  const { page } = t
  await page.getByLabel('Mesaj', { exact: true }).fill('/memory Yeni bağımlılık eklenmez')
  await page.keyboard.press('Enter')
  await page.locator('.memory', { hasText: 'Yeni bağımlılık eklenmez' }).waitFor()
  await page.getByLabel('Hafızada ara').fill('yok böyle')
  await page.getByText('Eşleşen kayıt yok').waitFor()
  await page.getByLabel('Hafızada ara').fill('')
  await page.getByRole('button', { name: 'Kayıt işlemleri' }).click()
  await page.getByRole('menuitem', { name: 'Devre dışı bırak' }).click()
  await page.locator('.memory', { hasText: 'kapalı' }).waitFor()
})

test('ayar kalıcıdır; hareket kapalıyken animasyon çalışmaz', async () => {
  const { page } = t
  await page.getByRole('button', { name: 'Ayarlar', exact: true }).click()
  await page.getByRole('button', { name: 'Görünüm' }).click()
  await page.getByRole('button', { name: /^Animasyonlar/ }).click()
  await page.getByRole('menuitemradio', { name: 'Kapalı' }).click()
  await page.waitForFunction(() => document.documentElement.dataset.motion === 'off')
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('dialog')!).animationName), 'none')
  await t.restart()
  await t.page.getByLabel('Mesaj', { exact: true }).waitFor()
  assert.equal(await t.page.evaluate(() => document.documentElement.dataset.motion), 'off')
})

test('proje arşivlenir, dosyalar kalır ve geri yüklenir', async () => {
  const { page } = t
  await page.getByRole('button', { name: 'Proje işlemleri' }).click()
  await page.getByRole('menuitem', { name: 'Arşivle' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Arşivle' }).click()
  await page.getByText('Hangi projeyle başlayalım?').waitFor()
  assert.ok(fs.existsSync(path.join(t.project, 'index.html')))
  await page.getByRole('button', { name: 'Tüm projeler' }).click()
  await page.getByRole('tab', { name: /Arşiv/ }).click()
  await page.getByRole('button', { name: 'Deneme Projesi: işlemler' }).click()
  await page.getByRole('menuitem', { name: 'Arşivden çıkar' }).click()
  await page.getByText('Arşiv boş').waitFor()
  assert.deepEqual(t.errors, [])
})
