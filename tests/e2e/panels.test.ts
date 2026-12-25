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
/** Sayfaya ulaşan fare olayları; genişlik tutmazsa nedenini hata iletisi söyler. */
const record = () => t.page.evaluate(() => {
  const seen: string[] = []
  Object.assign(window, { fareOlaylari: seen })
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    addEventListener(type, e => seen.push(`${type} x=${Math.round(e.clientX)} ${e.target instanceof Element ? e.target.className || e.target.tagName : ''}`), true)
  }
})
const leftIs = async (expected: number) => {
  await until(async () => Math.abs(await width('aside.left') - expected) <= 1).catch(async cause => {
    const seen = await t.page.evaluate(() => ((window as any).fareOlaylari as string[] | undefined)?.slice(-12).join('\n'))
    throw new Error(`Sol panel ${await width('aside.left')}, beklenen ${expected}.\nFare olayları:\n${seen || 'yok'}`, { cause })
  })
}

test('panel sürüklenir, genişlik saklanır, çift tık varsayılana döndürür', async () => {
  await record()
  const start = await width('aside.left')
  await drag('Sol panel genişliği', 60, 0)
  await leftIs(start + 60)
  await drag('Sol panel genişliği', -600, 0)
  await leftIs(200)
  await drag('Sol panel genişliği', 50, 0)
  await leftIs(250)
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
  await record()
  const start = await width('aside.left')
  const box = (await t.page.getByRole('separator', { name: 'Sol panel genişliği' }).boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const cdp = await t.page.context().newCDPSession(t.page)
  try {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, x, y })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, x: x + 40, y })
    await leftIs(start + 40)
  } finally {
    await cdp.detach()
  }
})

test('fare yakalaması kesilse de sürükleme bırakılana dek sürer', async () => {
  const { page } = t
  const start = await width('aside.left')
  const splitter = page.getByRole('separator', { name: 'Sol panel genişliği' })
  const box = (await splitter.boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  try {
    // Farenin olay kimliği Chromium'da her zaman 1'dir.
    assert.ok(await splitter.evaluate(el => { const had = el.hasPointerCapture(1); el.releasePointerCapture(1); return had }))
    await page.mouse.move(x - 15, y)
    await page.mouse.move(x - 30, y)
  } finally {
    // Test burada kırılırsa basılı kalan düğme sonraki testi de düşürürdü.
    await page.mouse.up()
  }
  await leftIs(start - 30)
  await page.mouse.move(x + 100, y)
  assert.ok(Math.abs(await width('aside.left') - start + 30) <= 1, 'bırakınca fareyi izlemez')
})

test('yakalama başlamadan kesilir ve bırakma haberi gelmezse panel fareyi izlemez', async () => {
  const { page } = t
  const start = await width('aside.left')
  const box = (await page.getByRole('separator', { name: 'Sol panel genişliği' }).boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  // Uygulamanın dinleyicisinden hemen sonra bırakılır: bu durumda lostpointercapture olayı gelmez.
  await page.evaluate(() => addEventListener('pointerdown', e => (e.target as Element).releasePointerCapture(e.pointerId), { once: true }))
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, x, y })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'none', buttons: 0, x: x + 30, y })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'none', buttons: 0, x: x + 60, y })
    await page.waitForTimeout(100)
    assert.ok(Math.abs(await width('aside.left') - start) <= 1)
  } finally {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, x, y })
    await cdp.detach()
  }
})

test('geç gelen eski ayar yeni panel genişliğini ezmez', async () => {
  const { app, page } = t
  // Araç listesinin ilk yanıtı tutulur: onunla birlikte okunan ayarlar bu sırada eskir.
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as any)._invokeHandlers as Map<string, (...args: unknown[]) => unknown>
    const real = handlers.get('trio')!
    const held = { waiting: false, release: () => {}, restore: () => { handlers.set('trio', real); held.release() } }
    Object.assign(globalThis, { tutulan: held })
    handlers.set('trio', async (...args) => {
      const result = await real(...args)
      if (args[1] === 'providers.list' && !held.waiting) { held.waiting = true; await new Promise<void>(done => { held.release = done }) }
      return result
    })
  })
  try {
    const start = await width('aside.left')
    await page.evaluate(() => (window as any).trio.call('settings.set', { key: 'editor.fontSize', value: 14 }))
    await until(() => app.evaluate(() => (globalThis as any).tutulan.waiting))
    await drag('Sol panel genişliği', 30, 0)
    await leftIs(start + 30)
    await app.evaluate(() => { (globalThis as any).tutulan.release() })
    await page.waitForTimeout(300)
    assert.ok(Math.abs(await width('aside.left') - start - 30) <= 1)
  } finally {
    // Test yarıda kırılsa da sonraki testler gerçek işleyiciyle sürer.
    await app.evaluate(() => { (globalThis as any).tutulan.restore() })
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

test('sürüklenirken kapanan panel fareyi izlemez, boyutu değişmez', async () => {
  const { page } = t
  const panel = page.locator('section.bottom')
  const height = () => panel.evaluate(el => Math.round(el.getBoundingClientRect().height))
  await page.keyboard.press('Control+j')
  await panel.waitFor()
  const start = await height()
  const box = (await page.getByRole('separator', { name: 'Alt panel yüksekliği' }).boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  try {
    await page.mouse.move(x, y + 30)
    await until(async () => Math.abs(await height() - start + 30) <= 1)
    await page.keyboard.press('Control+j')
    await panel.waitFor({ state: 'detached' })
    await page.mouse.move(x, y + 45)
  } finally {
    await page.mouse.up()
  }
  await page.keyboard.press('Control+j')
  await panel.waitFor()
  assert.ok(Math.abs(await height() - start) <= 1, 'yarıda kalan sürükleme kaydedilmez')
  await page.keyboard.press('Control+j')
  await panel.waitFor({ state: 'detached' })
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
