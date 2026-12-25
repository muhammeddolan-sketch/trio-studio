import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { ask, calls, openApp, openProject, until, type TestApp } from './app.ts'

/** Gerçek kasaya dokunulmaz: her sınama kendi geçici kasasını kurar. */
let t: TestApp
let vault: string
const put = (rel: string, text: string) => { fs.mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true }); fs.writeFileSync(path.join(vault, rel), text) }
const read = (rel: string) => fs.readFileSync(path.join(vault, rel), 'utf8')
const page = 'Projeler/Uygulamalar/Deneme Projesi.md'
before(async () => {
  t = await openApp()
  vault = path.join(t.dir, 'kasa')
  put('Projeler/Uygulamalar/Başka.md', '---\ntip: proje\ndurum: test\n---\n# Başka\n')
  put(page, '---\ntip: proje\ndurum: aktif\nsonraki: "ilk adım"\nguncellendi: 2026-01-01\n---\n⬅️ [[Uygulamalar]]\n\n# Deneme Projesi\n\n> [!summary] 📍 Durum\n> **Şu an:** başlangıç\n> **Sıradaki:** ilk adım\n\n## Kararlar\n2026-01-01 [[Core Web Vitals|CLS]] ölçülecek.\n')
  await openProject(t)
  await t.app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }) }, vault)
})
after(async () => { await t.close() })

test('kapalıyken görünmez; eksik kasa söylenir; sayfa önerilip bağlanır', async () => {
  const { page: ui } = t
  await ui.getByRole('tab', { name: 'Hafıza' }).click()
  assert.equal(await ui.getByRole('region', { name: 'Obsidian' }).count(), 0)
  await ui.keyboard.press('Control+,')
  await ui.getByRole('button', { name: 'Obsidian', exact: true }).click()
  await ui.getByRole('button', { name: 'Klasör seç' }).click()
  await ui.getByText('Kasada bulunamadı: AGENTS.md, Bilgi/Kayıt.md').waitFor()
  put('AGENTS.md', 'kurallar')
  put('Bilgi/Kayıt.md', '# Kayıt\n')
  await ui.keyboard.press('Escape')
  await ui.keyboard.press('Control+,')
  await ui.getByRole('button', { name: 'Obsidian', exact: true }).click()
  await ui.getByRole('button', { name: 'Deneme Projesi sayfasını bağla' }).click()
  await ui.getByRole('switch', { name: 'Kasayı kullan' }).click()
  await ui.getByRole('button', { name: /^Projenin sayfası.*Deneme Projesi/ }).waitFor()
  await ui.keyboard.press('Escape')
  await ui.getByText('Obsidian: Deneme Projesi').waitFor()
})

test('elle yazılan not onay beklemeden sayfaya ve Kayıt\'a girer; sayfa uygulamada okunur', async () => {
  const { page: ui } = t
  await ui.getByRole('button', { name: 'Kasaya not yaz' }).click()
  await ui.getByLabel('Not', { exact: true }).fill('a'.repeat(601))
  assert.equal(await ui.getByRole('button', { name: 'Kasaya yaz', exact: true }).isDisabled(), true)
  await ui.getByLabel('Not', { exact: true }).fill('Düğme tek renk kalacak. Gerekçe: sade ekran.')
  await ui.getByRole('button', { name: 'Kasaya yaz', exact: true }).click()
  await ui.getByText(/^Son not: karar/).waitFor()
  assert.match(read(page), /\d{4}-\d\d-\d\d Düğme tek renk kalacak\. Gerekçe: sade ekran\.\n/)
  assert.match(read('Bilgi/Kayıt.md'), /karar \| Deneme Projesi Düğme tek renk kalacak\n/)
  await ui.getByRole('button', { name: 'Sayfayı göster' }).click()
  const text = await ui.locator('.vault-page').innerText()
  assert.ok(text.includes('CLS ölçülecek') && !text.includes('[[') && !text.includes('[!summary]') && !text.includes('tip: proje'), text)
  await ui.keyboard.press('Escape')
})

test('asistanın kararı onay bekler; yazılamayan notun sebebi görünür; görev sayfayı okur', async () => {
  const { page: ui } = t
  await ask(t, 'Selam [hafiza:Ödeme iyzico ile yapılacak.] [hafiza:Atılacak karar.]')
  const memory = (text: string) => ui.locator('article.memory', { hasText: text })
  await memory('Ödeme iyzico').getByRole('button', { name: 'Kaydet' }).click()
  await memory('Atılacak').getByRole('button', { name: 'Kaydet' }).click()
  const vaultNote = (text: string) => ui.getByRole('region', { name: 'Obsidian' }).locator('article', { hasText: text })
  await vaultNote('Atılacak').getByRole('button', { name: 'Yok say' }).click()
  await vaultNote('Atılacak').waitFor({ state: 'detached' })
  const before = read(page)
  assert.ok(!before.includes('iyzico'), 'onaysız yazılmaz')
  fs.renameSync(path.join(vault, page), path.join(vault, 'gecici.md'))
  await vaultNote('Ödeme').getByRole('button', { name: 'Kasaya yaz' }).click()
  await vaultNote('Ödeme').getByText(/takip sayfası/).waitFor()
  fs.renameSync(path.join(vault, 'gecici.md'), path.join(vault, page))
  await vaultNote('Ödeme').getByRole('button', { name: 'Yeniden dene' }).click()
  await until(() => read(page).includes('Ödeme iyzico ile yapılacak.'))
  assert.ok(!read(page).includes('Atılacak'))
  await ask(t, '@Claude projeyi anlat')
  await until(() => calls(t).some(c => c.prompt.includes('projeyi anlat') && c.prompt.includes('Düğme tek renk kalacak')))
})

test('yarım kalan not başka projeye taşınmaz', async () => {
  const { page: ui } = t
  await ui.getByRole('button', { name: 'Kasaya not yaz' }).click()
  await ui.getByLabel('Not', { exact: true }).fill('Yalnız bu projenin kararı.')
  await t.app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }) }, fs.mkdtempSync(path.join(t.dir, 'ikinci-')))
  await ui.getByRole('button', { name: /^Deneme Projesi/ }).first().click()
  await ui.getByRole('menuitem', { name: 'Klasör aç' }).click()
  await ui.getByText('Bu projeye bir takip sayfası bağlı değil').waitFor()
  assert.equal(await ui.getByLabel('Not', { exact: true }).count(), 0)
  assert.deepEqual(t.errors, [])
})
