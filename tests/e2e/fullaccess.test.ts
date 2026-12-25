import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { ask, openApp, openProject, summaries, until, type TestApp } from './app.ts'

let t: TestApp
const at = (rel: string) => path.join(t.project, rel)
before(async () => { t = await openApp(); await openProject(t) })
after(async () => { await t.close() })
/** İşletim sistemi uyarısının yanıtı: 0 Vazgeç, 1 Tam izin ver. */
const answer = (response: number) => t.app.evaluate(({ dialog }, response) => { dialog.showMessageBox = async () => ({ response, checkboxChecked: false }) }, response)

test('yanıttaki komut tek tıkla projenin terminalinde çalışır', async () => {
  const { page } = t
  await ask(t, 'Selam [metin:```powershell\necho ("bir" + "inci")\nAdd-Content klasor.txt (Split-Path -Leaf $PWD)\n```] [metin:```json\n{"a": 1}\n```]')
  const run = page.getByRole('button', { name: 'Terminalde çalıştır' })
  // İstek geliştirme işi sayılır: yanıt dağıtım, uzman ve özet adımlarından sonra gelir.
  await run.waitFor({ timeout: 20_000 }).catch(async cause => {
    // Düğmenin yokluğu tek başına nedeni söylemez: istek gitmemiş, görev düşmüş veya özet bloğu atlamış olabilir.
    throw new Error(`Düğme çıkmadı.\nSohbet: ${await page.locator('.chat-inner').innerText()}\nÖzet istemi: ${summaries(t).at(-1) ?? 'yok'}\nHatalar: ${t.errors.join('\n') || 'yok'}`, { cause })
  })
  assert.equal(await page.locator('.message.reply .code').count(), 2)
  assert.equal(await run.count(), 1, 'kabuk olmayan blokta düğme yok')
  assert.equal(await page.locator('section.bottom').count(), 0, 'tıklamadan terminal açılmaz')
  await run.click()
  // Dar panelde uzun yol sözcük ortasından bölünür; boşluklar bu yüzden atılır.
  const screen = async () => (await page.locator('.xterm-rows').innerText()).replace(/\s+/g, '')
  // Dosya proje klasöründe oluşursa komut orada, ikinci satır da çalışmış demektir.
  const written = () => (fs.existsSync(at('klasor.txt')) ? fs.readFileSync(at('klasor.txt'), 'utf8').trim().split(/\r?\n/) : [])
  await until(async () => (await screen()).includes('birinci') && written().length === 1 && written()[0] === 'Deneme Projesi', 30_000)
  await until(async () => /PS[^>]*DenemeProjesi>$/.test(await screen()), 20_000)
  await run.click()
  await until(() => written().length === 2, 20_000)
  assert.equal(await page.locator('.terminal-tabs [aria-pressed]').count(), 1, 'boştaki terminal yeniden kullanılır')
  await page.locator('.terminal-tabs').getByRole('button', { name: /: kapat$/ }).click()
  await page.keyboard.press('Control+j')
})

test('onay kartından tam izin verilir, seçim yeniden başlatmada kalır ve yeniden sorulmaz', async () => {
  const run = () => t.page.getByRole('button', { name: 'Çalıştır', exact: true })
  await ask(t, '@Codex src/giris.css dosyasını düzenle [istek:echo tamam> bir.txt]')
  await run().waitFor()
  await answer(0)
  await t.page.getByRole('button', { name: 'Tam izin ver', exact: true }).click()
  await t.page.getByText('Tam izin verilmedi').waitFor()
  assert.equal(await run().count(), 1)
  assert.ok(!fs.existsSync(at('bir.txt')))
  await answer(1)
  await t.page.getByRole('button', { name: 'Tam izin ver', exact: true }).click()
  await run().waitFor({ state: 'detached' })
  await until(() => fs.existsSync(at('bir.txt')))

  await t.restart()
  await t.page.getByRole('button', { name: 'Ayarlar', exact: true }).click()
  await t.page.getByRole('button', { name: 'Yetkiler ve güvenlik' }).click()
  await t.page.getByRole('button', { name: 'Çalışma biçimi: Tam izin' }).waitFor()
  await t.page.keyboard.press('Escape')
  await ask(t, '@Codex src/giris.css dosyasını düzenle [istek:echo tamam> iki.txt]')
  await until(() => fs.existsSync(at('iki.txt')), 20_000)
  assert.equal(await run().count(), 0)
  assert.deepEqual(t.errors, [])
})
