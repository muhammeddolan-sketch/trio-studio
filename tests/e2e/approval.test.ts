import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { ask, openApp, openProject, type TestApp } from './app.ts'

let t: TestApp
const at = (rel: string) => path.join(t.project, rel)
const lines = Array.from({ length: 30 }, (_, i) => `satır ${i + 1}`)
before(async () => { t = await openApp({ 'uzun.txt': lines.join('\n') + '\n', 'src/a.ts': 'export const a = 1\n' }); await openProject(t) })
after(async () => { await t.close() })
const newChat = () => t.page.getByRole('button', { name: 'Yeni sohbet', exact: true }).first().click()

test('silme ve komut onaysız gerçekleşmez', async () => {
  await ask(t, '@Codex src/a.ts dosyasını sil [sil:src/a.ts] [istek:echo tamam> cikti.txt]')
  await t.page.getByText('1 dosya onayını bekliyor').waitFor()
  assert.ok(fs.existsSync(at('src/a.ts')))
  await t.page.getByRole('button', { name: 'Uygula', exact: true }).click()
  const run = t.page.getByRole('button', { name: 'Çalıştır', exact: true })
  await run.waitFor()
  assert.ok(!fs.existsSync(at('src/a.ts')))
  assert.ok(!fs.existsSync(at('cikti.txt')))
  await run.click()
  await run.waitFor({ state: 'detached' })
  for (let i = 0; i < 50 && !fs.existsSync(at('cikti.txt')); i++) await t.page.waitForTimeout(100)
  assert.ok(fs.existsSync(at('cikti.txt')))
})

test('"her değişiklikte sor" kipinde yalnız seçilen bölüm yazılır', async () => {
  await t.page.getByRole('button', { name: 'Ayarlar', exact: true }).click()
  await t.page.getByRole('button', { name: 'Yetkiler ve güvenlik' }).click()
  await t.page.getByRole('button', { name: /^Kod değişiklikleri/ }).click()
  await t.page.getByRole('menuitemradio', { name: 'Her değişiklikte sor' }).click()
  await t.page.keyboard.press('Escape')
  await newChat()
  const next = lines.with(1, 'YENİ BAŞ').with(27, 'YENİ SON').join('\\n') + '\\n'
  await ask(t, `@Codex uzun.txt dosyasını düzenle [yaz:uzun.txt=${next}]`)
  await t.page.getByText('1 dosya onayını bekliyor').waitFor()
  assert.equal(fs.readFileSync(at('uzun.txt'), 'utf8'), lines.join('\n') + '\n')
  await t.page.getByRole('button', { name: 'İncele', exact: true }).click()
  await t.page.getByRole('checkbox', { name: '2. bölümü uygula' }).click()
  await t.page.getByRole('button', { name: 'Seçilenleri uygula' }).click()
  await t.page.getByRole('button', { name: 'Tümünü geri al' }).waitFor()
  const text = fs.readFileSync(at('uzun.txt'), 'utf8')
  assert.match(text, /YENİ BAŞ/)
  assert.doesNotMatch(text, /YENİ SON/)
  await t.page.keyboard.press('Escape')
})

test('dışarıda değişen dosya ezilmez, karar kullanıcıya kalır', async () => {
  await newChat()
  await ask(t, '@Codex src/giris.css dosyasını düzenle [yaz:src/giris.css=asistan] ')
  await t.page.getByText('1 dosya onayını bekliyor').waitFor()
  fs.writeFileSync(at('src/giris.css'), 'benim')
  await t.page.getByRole('button', { name: 'Uygula', exact: true }).click()
  await t.page.getByText('1 dosyada çakışma').waitFor()
  assert.equal(fs.readFileSync(at('src/giris.css'), 'utf8'), 'benim')
  await t.page.getByRole('button', { name: 'İncele', exact: true }).click()
  await t.page.getByRole('button', { name: 'Benimki kalsın' }).click()
  await t.page.getByRole('button', { name: 'Benimki kalsın' }).waitFor({ state: 'detached' })
  assert.equal(fs.readFileSync(at('src/giris.css'), 'utf8'), 'benim')
  assert.deepEqual(t.errors, [])
})
