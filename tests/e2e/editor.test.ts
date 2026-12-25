import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { ask, calls, openApp, openProject, until, type TestApp } from './app.ts'

let t: TestApp
before(async () => {
  t = await openApp({
    'a.ts': 'const bir = 1\nconst iki = 2\n', 'karisik.txt': 'x\r\ny\nz\r\n', 'kapat.txt': 'eski\n', 'tasi.txt': 'metin\n', 'dis.txt': 'ilk\n', 'src/a.ts': 'export {}\n',
    'resim.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle r="9" cx="10" cy="10" fill="red"/></svg>'
  })
  fs.writeFileSync(path.join(t.project, 'veri.bin'), Buffer.from([0, 1, 2, 3]))
  await openProject(t)
})
after(async () => { await t.close() })

const disk = (rel: string) => fs.readFileSync(path.join(t.project, rel), 'utf8')
const open = async (name: string) => {
  await t.page.locator('.tree').getByRole('button', { name, exact: true }).click()
  await t.page.getByRole('region', { name, exact: true }).waitFor()
}
const lines = () => t.page.locator('.editor-host .view-lines')
const tab = (name: string | RegExp) => t.page.locator('.center-tabs').getByRole('button', { name, exact: typeof name === 'string' })
const typeAtEnd = async (text: string) => { await lines().click(); await t.page.keyboard.press('Control+End'); await t.page.keyboard.type(text) }

test('yazılan metin kaydedilir, sürüm karşılaştırılır, sekme kapanınca orta alan sohbete döner', async () => {
  const { page } = t
  await open('a.ts')
  await typeAtEnd('const uc = 3')
  await page.getByRole('button', { name: 'Kaydet', exact: true }).waitFor()
  await tab('a.ts: kaydedilmedi, kapat').waitFor()
  assert.equal(disk('a.ts'), 'const bir = 1\nconst iki = 2\n', 'kaydedilmeden diske yazılmaz')
  await page.keyboard.press('Control+s')
  await until(() => disk('a.ts') === 'const bir = 1\nconst iki = 2\nconst uc = 3')
  await tab('a.ts: kapat').waitFor()
  await page.getByRole('button', { name: 'Sürümler' }).click()
  await page.getByRole('menuitem', { name: /Elle düzenleme: a\.ts/ }).click()
  await page.getByText(/^Solda: /).waitFor()
  await page.locator('.modified-in-monaco-diff-editor .view-line', { hasText: 'const uc' }).waitFor()
  await page.getByRole('button', { name: 'Karşılaştırmayı kapat' }).click()
  await page.keyboard.press('Control+w')
  await page.locator('.center-tabs').waitFor({ state: 'detached' })
  assert.equal(await page.locator('#istek').isVisible(), true)
})

test('satır sonları karışık dosyada yalnız değişen satır değişir', async () => {
  await open('karisik.txt')
  await typeAtEnd('son')
  await t.page.keyboard.press('Control+s')
  await until(() => disk('karisik.txt') !== 'x\r\ny\nz\r\n')
  assert.equal(disk('karisik.txt'), 'x\r\ny\nz\r\nson')
  await t.page.keyboard.press('Control+w')
})

test('kaydedilmemiş sekme kapanırken sorar: vazgeç, kaydetme, kaydet', async () => {
  const { page } = t
  await open('kapat.txt')
  await typeAtEnd('bir')
  const close = () => tab('kapat.txt: kaydedilmedi, kapat').click()
  await close()
  await page.getByRole('dialog').getByRole('button', { name: 'Vazgeç' }).click()
  assert.ok((await lines().innerText()).includes('bir'))
  await close()
  await page.getByRole('dialog').getByRole('button', { name: 'Kaydetme' }).click()
  await page.locator('.center-tabs').waitFor({ state: 'detached' })
  assert.equal(disk('kapat.txt'), 'eski\n')
  await open('kapat.txt')
  await typeAtEnd('iki')
  await close()
  await page.getByRole('dialog').getByRole('button', { name: 'Kaydet', exact: true }).click()
  await page.locator('.center-tabs').waitFor({ state: 'detached' })
  assert.equal(disk('kapat.txt'), 'eski\niki')
})

test('dışarıda değişen dosya: temizse yenilenir, değilse sorar; silinen dosya yeniden oluşturulur', async () => {
  const { page } = t
  const put = (text: string) => fs.writeFileSync(path.join(t.project, 'dis.txt'), text)
  await open('dis.txt')
  await lines().click()
  put('disaridan bir\n')
  await page.locator('.view-line', { hasText: 'disaridan bir' }).waitFor()
  await typeAtEnd('benim')
  put('disaridan iki\n')
  await page.getByText('Dosya diskte değişti').waitFor()
  await page.getByRole('button', { name: 'Karşılaştır', exact: true }).click()
  await page.getByText('Solda: Diskteki yeni sürüm').waitFor()
  await page.getByRole('button', { name: 'Karşılaştırmayı kapat' }).click()
  await page.getByRole('button', { name: 'Benimkini yaz' }).click()
  await until(() => disk('dis.txt').replaceAll('\r', '') === 'disaridan bir\nbenim')
  // Metin geri alınıp temizlense de düğme dediğini yapar; ekrandaki ile diskteki sessizce ayrı kalmaz.
  await typeAtEnd('?')
  put('araya giren\n')
  await page.getByText('Dosya diskte değişti').waitFor()
  await lines().click()
  await page.keyboard.press('Control+z')
  await tab('dis.txt: kapat').waitFor()
  await page.getByRole('button', { name: 'Benimkini yaz' }).click()
  await until(() => disk('dis.txt').replaceAll('\r', '') === 'disaridan bir\nbenim')
  await typeAtEnd('!')
  put('disaridan uc\n')
  await page.getByRole('button', { name: 'Diskteki sürümü al' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Diskteki sürümü al' }).click()
  await page.locator('.view-line', { hasText: 'disaridan uc' }).waitFor()
  assert.equal(disk('dis.txt'), 'disaridan uc\n')
  fs.rmSync(path.join(t.project, 'dis.txt'))
  await page.getByText('Dosya silinmiş veya taşınmış.').waitFor()
  await typeAtEnd('x')
  await page.keyboard.press('Control+s')
  await page.getByText('Diskte böyle bir dosya yok').waitFor()
  await page.getByRole('button', { name: 'Yeniden oluştur', exact: true }).click()
  await until(() => fs.existsSync(path.join(t.project, 'dis.txt')) && disk('dis.txt') === 'disaridan uc\nx')
  await page.getByText('Dosya silinmiş').waitFor({ state: 'detached' })
  await page.keyboard.press('Control+w')
})

test('asistanın değiştirdiği dosya açık sekmede yenilenir', async () => {
  await open('a.ts')
  await tab('Sohbet').click()
  await ask(t, '@Codex a.ts dosyasını düzenle [yaz:a.ts=const bes = 5]')
  await tab('a.ts').click()
  await t.page.locator('.editor-host .view-line', { hasText: 'const bes' }).waitFor()
  await t.page.keyboard.press('Control+w')
})

test('seçim ve kaydedilmemiş dosya uyarısı göreve taşınır', async () => {
  const { page } = t
  await open('a.ts')
  await lines().click()
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('Shift+End')
  await page.getByRole('button', { name: 'Seçimi asistana gönder' }).click()
  const input = page.getByLabel('Mesaj', { exact: true })
  await until(async () => (await input.inputValue()).includes('const bes = 5'))
  assert.match(await input.inputValue(), /a\.ts, 1\. satır/)
  await input.fill('')
  await tab('a.ts').click()
  await typeAtEnd('\nconst alti = 6')
  await tab('Sohbet').click()
  await page.getByText('1 dosya kaydedilmedi. Asistan diskteki halini görür.').waitFor()
  await page.locator('.composer').getByRole('button', { name: 'Kaydet', exact: true }).click()
  await until(() => disk('a.ts').includes('const alti'))
  await page.getByText('dosya kaydedilmedi').waitFor({ state: 'detached' })
  await ask(t, '@Antigravity a.ts ne yapıyor')
  await until(() => calls(t).some(c => c.prompt.includes('const alti = 6')))
  await tab('a.ts: kapat').click()
})

test('yeniden adlandırma ve çöpe taşıma açık sekmeyi izler', async () => {
  const { page } = t
  await open('tasi.txt')
  await page.locator('.tree').getByRole('button', { name: 'tasi.txt', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Yeniden adlandır' }).click()
  await page.getByLabel('Yeni ad').fill('tasindi.ts')
  await page.keyboard.press('Enter')
  await tab('tasindi.ts').waitFor()
  await typeAtEnd('x')
  await page.keyboard.press('Control+s')
  await until(() => disk('tasindi.ts') === 'metin\nx')
  assert.ok(!fs.existsSync(path.join(t.project, 'tasi.txt')))
  await page.keyboard.press('Control+w')
})

test('görsel gösterilir; ikili ve gizli dosya açılmaz', async () => {
  const { page } = t
  await open('resim.svg')
  await until(() => page.locator('.image-view img').evaluate((img: HTMLImageElement) => img.naturalWidth === 20))
  await open('veri.bin')
  await page.getByText('İkili dosya önizlenemiyor.').waitFor()
  assert.equal(await page.locator('.editor-host').count(), 0)
  const projectId = await page.evaluate(async () => { const { value } = await (window as any).trio.call('projects.list', undefined) as any; return value[0].id })
  const read = await page.evaluate(async projectId => await (window as any).trio.call('files.read', { projectId, path: '.env' }), projectId)
  assert.match(JSON.stringify(read), /Gizli dosya/)
  for (const name of ['veri.bin', 'resim.svg']) await tab(`${name}: kapat`).click()
})

test('kaydedilmemiş dosya varken proje değiştirme ve kapanma sorar', async () => {
  const { page, app } = t
  await open('a.ts')
  await typeAtEnd('//')
  await app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }) }, fs.mkdtempSync(path.join(t.dir, 'ikinci-')))
  const pick = async () => { await page.getByRole('button', { name: /^Deneme Projesi/ }).first().click(); await page.getByRole('menuitem', { name: 'Klasör aç' }).click() }
  await pick()
  await page.getByRole('dialog').getByRole('button', { name: 'Vazgeç' }).click()
  await tab('a.ts: kaydedilmedi, kapat').waitFor()

  // 0: Kapatma. Pencere açık kalır, sorulan metin sayıyı söyler.
  await app.evaluate(({ dialog, BrowserWindow }) => {
    (globalThis as any).sorulan = []
    dialog.showMessageBox = (async (...args: any[]) => { (globalThis as any).sorulan.push(args.at(-1)); return { response: 0, checkboxChecked: false } }) as any
    BrowserWindow.getAllWindows()[0]!.close()
  })
  await until(() => app.evaluate(() => (globalThis as any).sorulan.length === 1))
  const asked = await app.evaluate(() => (globalThis as any).sorulan[0])
  assert.match(JSON.stringify(asked), /1 dosya kaydedilmedi.*Kaydetmeden kapat/)
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible()), true)
  // Yedeğe dönüş de aynı soruyu sorar. Vazgeçilirse sonraki açılışta kendiliğinden uygulanmaz.
  await page.evaluate(async () => { const { call } = (window as any).trio; await call('storage.backup'); const { value } = await call('storage.info'); await call('storage.restore', { name: value.backups[0].name }) })
  await until(() => app.evaluate(() => (globalThis as any).sorulan.length === 2))
  assert.ok(!fs.existsSync(path.join(t.dir, 'veri/veri/geri-yukle.txt')))
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }) })

  await pick()
  await page.getByRole('dialog').getByRole('button', { name: 'Kaydetme' }).click()
  await page.locator('.center-tabs').waitFor({ state: 'detached' })
  await page.getByRole('heading', { name: /^ikinci-/ }).waitFor()
  assert.ok(!disk('a.ts').endsWith('//'))
  assert.deepEqual(t.errors, [])
})
