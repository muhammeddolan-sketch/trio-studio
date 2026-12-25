import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { ask, openApp, openProject, until, type TestApp } from './app.ts'

let t: TestApp
before(async () => { t = await openApp(); await openProject(t) })
after(async () => { await t.close() })
const width = (selector: string) => t.page.locator(selector).evaluate(el => Math.round(el.getBoundingClientRect().width))
const drag = async (label: string, dx: number, dy: number) => {
  const box = (await t.page.getByRole('separator', { name: label }).boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await t.page.mouse.move(x, y)
  await t.page.mouse.down()
  await t.page.mouse.move(x + dx / 2, y + dy / 2)
  await t.page.mouse.move(x + dx, y + dy)
  await t.page.mouse.up()
}

test('panel sürüklenir, genişlik saklanır, çift tık varsayılana döndürür', async () => {
  const start = await width('aside.left')
  await drag('Sol panel genişliği', 60, 0)
  await until(async () => Math.abs(await width('aside.left') - start - 60) <= 1)
  await drag('Sol panel genişliği', -600, 0)
  await until(async () => await width('aside.left') === 200)
  await drag('Sol panel genişliği', 50, 0)
  await until(async () => await width('aside.left') === 250)
  const right = await width('aside.right')
  await t.page.getByRole('separator', { name: 'Sağ panel genişliği' }).press('ArrowLeft')
  await until(async () => await width('aside.right') === right + 16)
  await t.restart()
  await t.page.locator('aside.left').waitFor()
  assert.equal(await width('aside.left'), 250)
  assert.equal(await width('aside.right'), right + 16)
  const box = (await t.page.getByRole('separator', { name: 'Sol panel genişliği' }).boundingBox())!
  await t.page.mouse.dblclick(box.x, box.y + box.height / 2)
  await until(async () => await width('aside.left') === start)
})

test('ara hareket olayı gelmese de panel bırakılan konuma gider', async () => {
  const start = await width('aside.left')
  const box = (await t.page.getByRole('separator', { name: 'Sol panel genişliği' }).boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const cdp = await t.page.context().newCDPSession(t.page)
  try {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, x, y })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, x: x + 40, y })
    await until(async () => Math.abs(await width('aside.left') - start - 40) <= 1)
  } finally {
    await cdp.detach()
  }
})

test('yalnız sohbet kipi panelleri kapatır ve aynen geri getirir', async () => {
  const { page } = t
  await page.keyboard.press('Control+j')
  await page.locator('section.bottom').waitFor()
  await drag('Alt panel yüksekliği', 0, -40)
  await page.keyboard.press('Control+Shift+f')
  await until(async () => await page.locator('aside, section.bottom').count() === 0)
  await page.keyboard.press('Control+Shift+f')
  await until(async () => await page.locator('aside, section.bottom').count() === 3)
  await page.keyboard.press('Control+j')
})

test('terminale yazılır, seçilen çıktı asistana taşınır', async () => {
  const { page } = t
  await page.getByLabel('Mesaj', { exact: true }).fill('Şuna bak')
  await page.keyboard.press('Control+j')
  await page.getByRole('tab', { name: 'Terminal' }).click()
  await page.getByRole('button', { name: 'Terminal aç' }).click()
  const screen = page.locator('.xterm-rows')
  await until(async () => /PS .*Deneme Projesi>/.test((await screen.innerText()).replace(/\s*\n\s*/g, ' ')), 20_000)
  await page.keyboard.type('echo ("tri" + "ocikti")')
  await page.keyboard.press('Enter')
  const line = page.locator('.xterm-rows > div', { hasText: /^\s*triocikti\s*$/ })
  await line.waitFor()
  const box = (await line.boundingBox())!
  await page.mouse.dblclick(box.x + 20, box.y + box.height / 2)
  await page.getByRole('button', { name: 'Seçimi asistana gönder' }).click()
  assert.match(await page.getByLabel('Mesaj', { exact: true }).inputValue(), /^Şuna bak\n\nTerminal çıktısı:\n\n```\ntriocikti\n```/)
  await page.getByLabel('Mesaj', { exact: true }).fill('')
  await page.locator('.terminal-tabs').getByRole('button', { name: /: kapat$/ }).click()
  await page.getByText('Açık terminal yok').waitFor()
  await page.keyboard.press('Control+j')
})

test('hafıza kaydı düzenlenir, sabitlenir, önemi değişir; öneri kabul edilir ve yok sayılır', async () => {
  const { page } = t
  await page.getByRole('tab', { name: 'Hafıza' }).click()
  await page.getByRole('button', { name: 'Kayıt ekle' }).click()
  await page.getByRole('button', { name: /^Tür/ }).click()
  await page.getByRole('menuitemradio', { name: 'Tercih' }).click()
  await page.getByLabel('İçerik').fill('Renkler sade olsun')
  await page.getByRole('button', { name: 'Kaydet' }).click()
  const memory = (text: string) => page.locator('.memory', { hasText: text })
  const menu = async (text: string, item: string, role: 'menuitem' | 'menuitemradio' = 'menuitem') => {
    await memory(text).getByRole('button', { name: 'Kayıt işlemleri' }).click()
    await page.getByRole(role, { name: item, exact: true }).click()
  }
  await memory('Renkler sade olsun').getByText('Tercih').waitFor()
  await menu('Renkler sade', 'Düzenle')
  await page.getByLabel('İçerik').fill('Renkler çok sade olsun')
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await menu('çok sade', 'Her görevde kullan')
  await memory('çok sade').locator('header > svg').waitFor()
  await menu('çok sade', 'Yüksek', 'menuitemradio')
  await memory('çok sade').getByRole('button', { name: 'Kayıt işlemleri' }).click()
  await page.getByRole('menuitemradio', { name: 'Yüksek', checked: true }).waitFor()
  await page.keyboard.press('Escape')
  await menu('çok sade', 'Eskimiş say')
  await memory('çok sade').getByText('eskimiş').waitFor()
  await menu('çok sade', 'Etkinleştir')

  await ask(t, 'Selam [hafiza:Ödeme iyzico ile] [hafiza:Atılacak öneri]')
  await memory('Atılacak öneri').getByRole('button', { name: 'Yok say' }).click()
  await memory('Atılacak öneri').waitFor({ state: 'detached' })
  await memory('Ödeme iyzico ile').getByRole('button', { name: 'Kaydet' }).click()
  await memory('Ödeme iyzico ile').getByText('Asistan önerisi').waitFor()
  await menu('çok sade', 'Sil')
  await page.getByRole('dialog').getByRole('button', { name: 'Sil', exact: true }).click()
  await memory('çok sade').waitFor({ state: 'detached' })
  assert.deepEqual(t.errors, [])
})

test('çizim hatasında sebep görünür ve uygulama yeniden yüklenir', async () => {
  const { page } = t
  await page.evaluate(() => { Map.groupBy = () => { throw new Error('deneme hatası') } })
  await page.getByRole('button', { name: /^Limitler/ }).click()
  await page.locator('.fatal', { hasText: 'deneme hatası' }).waitFor()
  await page.getByRole('button', { name: 'Yeniden yükle' }).click()
  await page.getByLabel('Mesaj', { exact: true }).waitFor()
  assert.equal(await page.locator('.fatal').count(), 0)
  assert.ok(t.errors.splice(0).every(e => /deneme hatası/.test(e)))
})
