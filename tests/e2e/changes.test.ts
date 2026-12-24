import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { ask, openApp, openProject, until, type TestApp } from './app.ts'

let t: TestApp
const at = (rel: string) => path.join(t.project, rel)
const read = (rel: string) => fs.readFileSync(at(rel), 'utf8')
before(async () => {
  t = await openApp({
    'src/a.ts': 'export const a = 1\n', 'src/b.ts': 'export const b = 1\n', 'haric/plan.txt': 'x\n',
    'kontrol.js': 'console.log("HATA: eksik alan"); process.exitCode = 3\n', 'surekli.js': 'console.log("basladi"); setInterval(() => {}, 1000)\n'
  })
  await openProject(t)
})
after(async () => { await t.close() })
const confirm = (action: string) => t.page.getByRole('dialog').last().getByRole('button', { name: action, exact: true }).click()
const projectSettings = async () => {
  await t.page.getByRole('button', { name: 'Proje işlemleri' }).click()
  await t.page.getByRole('menuitem', { name: 'Proje ayarları' }).click()
}

test('geri dönüş noktası adlandırılır, tek dosya geri alınır', async () => {
  const { page } = t
  await ask(t, '@Codex src/a.ts ve src/b.ts dosyalarını düzenle [yaz:src/a.ts=yeni a] [yaz:src/b.ts=yeni b]')
  await page.getByRole('button', { name: 'İncele', exact: true }).click()
  await page.getByRole('button', { name: 'Noktayı adlandır' }).click()
  await page.getByLabel('Ad', { exact: true }).fill('Yeni düzen')
  await page.keyboard.press('Enter')
  await page.getByRole('heading', { name: 'Yeni düzen' }).waitFor()
  await page.getByRole('navigation', { name: 'Değişen dosyalar' }).getByRole('button', { name: /b\.ts/ }).click()
  await page.getByRole('button', { name: 'Dosyayı geri al' }).click()
  await confirm('Geri al')
  await page.getByText('1 dosya geri alındı').waitFor()
  assert.equal(read('src/a.ts'), 'yeni a')
  assert.equal(read('src/b.ts'), 'export const b = 1\n')
  await page.getByRole('navigation', { name: 'Değişen dosyalar' }).getByRole('button', { name: /b\.ts\s*geri alındı/ }).waitFor()
  await page.keyboard.press('Escape')
})

test('proje adı ve çalışma biçimi değişir; çakışmada asistanın sürümü seçilebilir', async () => {
  const { page } = t
  await projectSettings()
  await page.getByLabel('Ad', { exact: true }).fill('Yeni Ad')
  await page.getByRole('button', { name: /^Çalışma biçimi/ }).click()
  await page.getByRole('menuitemradio', { name: 'Her değişiklikte sor' }).click()
  await page.keyboard.press('Escape')
  await page.locator('.project-switch', { hasText: 'Yeni Ad' }).waitFor()
  await page.locator('.new-chat').click()
  await ask(t, '@Codex src/giris.css dosyasını düzenle [yaz:src/giris.css=asistan]')
  await page.getByText('1 dosya onayını bekliyor').waitFor()
  fs.writeFileSync(at('src/giris.css'), 'benim')
  await page.getByRole('button', { name: 'Uygula', exact: true }).click()
  await page.getByText('1 dosyada çakışma').waitFor()
  await page.getByRole('button', { name: 'İncele', exact: true }).click()
  await page.getByRole('button', { name: 'Asistanınkini yaz' }).click()
  await confirm('Üzerine yaz')
  await until(() => read('src/giris.css') === 'asistan')
  await page.getByRole('button', { name: 'Tümünü geri al' }).click()
  await confirm('Geri al')
  await until(() => read('src/giris.css') === 'benim')
  await page.keyboard.press('Escape')
})

test('hariç tutulan klasör aramadan düşer, sonra Yenile ile dosyalar tazelenir', async () => {
  const { page } = t
  const find = async (text: string) => {
    await page.keyboard.press('Control+p')
    await page.getByRole('combobox', { name: 'Ara' }).fill(text)
  }
  await find('plan.txt')
  await page.getByRole('option', { name: /plan\.txt/ }).waitFor()
  await page.keyboard.press('Escape')
  await projectSettings()
  await page.getByLabel('Hariç tutulanlar').fill('haric/')
  await page.keyboard.press('Escape')
  await until(async () => {
    await find('plan.txt')
    await page.waitForTimeout(400)
    const empty = await page.getByText('Sonuç yok').isVisible()
    await page.keyboard.press('Escape')
    return empty
  })
  await page.getByRole('button', { name: 'Dosya işlemleri' }).click()
  await page.getByRole('menuitem', { name: 'Yenile' }).click()
  await page.getByRole('button', { name: 'index.html', exact: true }).waitFor()
})

test('onaylı komut çalışır, hatası asistana taşınır, süren işlem durdurulur', async () => {
  const { page } = t
  const add = async (command: string) => {
    await page.getByLabel('Yeni doğrulama komutu').fill(command)
    await page.getByRole('button', { name: 'Onayla ve ekle' }).click()
    const auto = page.getByRole('switch', { name: `${command}: kendiliğinden çalıştır` })
    await auto.click()
    await until(async () => await auto.getAttribute('aria-checked') === 'false')
    await page.locator('.inline', { has: auto }).getByRole('button', { name: 'Şimdi çalıştır' }).click()
  }
  await projectSettings()
  await add('node kontrol.js')
  await add('node surekli.js')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+j')
  await page.getByText('basladi').waitFor()
  await page.locator('section.bottom').getByRole('button', { name: 'Durdur' }).click()
  await page.locator('.process', { hasText: 'surekli.js' }).getByText(/çıkış kodu/).waitFor()
  await page.getByLabel('Mesaj', { exact: true }).fill('Yarım kalan not')
  await page.locator('.process', { hasText: 'kontrol.js' }).getByRole('button', { name: 'Asistana sor' }).click()
  assert.match(await page.getByLabel('Mesaj', { exact: true }).inputValue(), /^\/fix `node kontrol\.js` komutu başarısız oldu \(kod 3\):[\s\S]*HATA: eksik alan[\s\S]*Yarım kalan not$/)
  await page.getByLabel('Mesaj', { exact: true }).fill('')
  await page.keyboard.press('Control+j')
})

test('klasörü taşınan proje yeniden bağlanır, sohbetleri durur', async () => {
  await t.page.getByRole('button', { name: 'Proje işlemleri' }).click()
  await t.page.getByRole('menuitem', { name: 'Projeyi kapat' }).click()
  await t.page.getByText('Hangi projeyle başlayalım?').waitFor()
  await t.app.close()
  const moved = path.join(t.dir, 'Taşınan')
  fs.renameSync(t.project, moved)
  t.project = moved
  await t.open()
  await t.page.getByRole('button', { name: /Klasör yerinde değil/ }).click()
  await t.page.getByLabel('Mesaj', { exact: true }).waitFor()
  await t.page.locator('.side-chats .row', { hasText: 'src/giris.css' }).waitFor()
  assert.equal(await t.page.locator('.project-switch .select').getAttribute('title'), moved)
  assert.deepEqual(t.errors, [])
})
