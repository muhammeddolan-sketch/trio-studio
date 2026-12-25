import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { openApp, openProject, resize, until, type TestApp } from './app.ts'

let t: TestApp
const seen: string[] = []
// Gerçek bir geliştirme sunucusu gibi: oturum çerezi verir, çerçeve içinde açılmayı reddeder.
const site = http.createServer((q, r) => {
  seen.push(`${q.url} ${q.headers.cookie ?? '-'}`)
  if (q.url === '/dis') return void r.writeHead(302, { location: 'https://example.com/' }).end()
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'oturum=1; Path=/; HttpOnly; SameSite=Strict', 'x-frame-options': 'DENY' })
  r.end(`<title>Deneme sitesi</title><body style="margin:0;height:100vh"><h1>Sayfa ${q.url}</h1><a id="ic" href="/ic">iç</a> <a id="yeni" target="_blank" href="/yeni">yeni</a> <a id="dis" href="https://example.com/a">dış</a> <a id="yon" href="/dis">yönlenen</a>
    <button style="position:fixed;right:20px;bottom:20px" onclick="this.textContent='basıldı'">sağ alt</button><script>console.error('hata ' + location.pathname); console.warn('uyarı')</script>`)
}).listen(0)
const { port } = site.address() as AddressInfo

beforeEach(async context => {
  if (!('after' in context)) throw new Error('Önizleme için test bağlamı gerekli.')
  seen.length = 0
  t = await openApp({ 'paket.html': '<link rel="stylesheet" href="/stil.css"><h1>Düz ş site</h1>', 'stil.css': 'h1 { color: rgb(1, 2, 3) }' })
  const current = t
  context.after(() => current.close())
  current.page.on('crash', () => context.diagnostic('Electron ana sayfa işlemi çöktü.'))
  await resize(t, 1280, 800)
  await openProject(t)
  await t.page.evaluate(() => document.fonts.ready.then(() => undefined))
})
after(() => { site.close() })

const pane = () => t.page.getByRole('region', { name: 'Önizleme' })
const button = (name: string | RegExp) => pane().getByRole('button', { name, exact: typeof name === 'string' })
const address = () => t.page.getByRole('textbox', { name: 'Adres' })
/** Önizlenen sayfanın içinde çalışır. */
const guest = <T = string>(js: string) => t.app.evaluate(({ webContents }, js) => webContents.getAllWebContents().find(w => w.getType() === 'webview')!.executeJavaScript(js, true), js) as Promise<T>
const title = (text: string) => until(async () => await guest('document.querySelector("h1")?.textContent').catch(() => '') === text)
const go = async (text: string) => {
  if (!await pane().isVisible()) {
    await t.page.getByRole('button', { name: 'Önizleme', exact: true }).first().click()
  }
  await address().fill(text)
  await address().press('Enter')
}

test('düz site sunucusuz açılır, dosya değişince yenilenir, gizli dosya verilmez', async () => {
  const { page } = t
  await page.getByRole('button', { name: 'paket.html', exact: true }).click({ button: 'right' })
  const item = page.getByRole('menuitem', { name: 'Önizlemede aç' })
  await item.evaluate(async el => {
    await Promise.all(el.closest('.popover')?.getAnimations().map(a => a.finished) ?? [])
  })
  await item.click()
  await title('Düz ş site')
  assert.equal(await address().inputValue(), 'paket.html')
  assert.equal(await guest('getComputedStyle(document.querySelector("h1")).color'), 'rgb(1, 2, 3)')
  assert.deepEqual(await guest('Promise.all(["/.env", "/.git/config", "/../x", "/stil.css"].map(u => fetch(u).then(r => r.status)))'), [404, 404, 404, 200])
  assert.equal(await guest('typeof require + typeof process + typeof window.trio'), 'undefinedundefinedundefined')
  fs.writeFileSync(path.join(t.project, 'paket.html'), '<h1>Yenilendi</h1>')
  await title('Yenilendi')
})

test('yerel site oturum çereziyle gezilir, bağlantılar ve geri çalışır', async () => {
  await go(String(port))
  await title('Sayfa /')
  assert.equal(await address().inputValue(), `localhost:${port}`)
  await guest('document.querySelector("#ic").click()')
  await title('Sayfa /ic')
  assert.ok(seen.includes('/ic oturum=1'))
  await guest('document.querySelector("#yeni").click()')
  await title('Sayfa /yeni')
  await guest('history.pushState({}, "", "/uygulama?a=1")')
  await until(async () => await address().inputValue() === `localhost:${port}/uygulama?a=1`)
  await button('Geri').click()
  await until(async () => await address().inputValue() === `localhost:${port}/yeni`)
  await button('Geri').click()
  await title('Sayfa /ic')
  // UTF-8 olmayan kaçış dizisi adres kutusunu düşürmez.
  await go(`localhost:${port}/?ad=%FE`)
  await title('Sayfa /?ad=%FE')
  assert.equal(await address().inputValue(), `localhost:${port}/?ad=%FE`)
  await go(`localhost:${port}/dogrudan`)
  await title('Sayfa /dogrudan')
})

test('dış adres açılmaz: bağlantı, yönlenme, betik ve adres kutusu', async () => {
  const { page, app } = t
  const here = `localhost:${port}/dogrudan`
  await go(here)
  await title('Sayfa /dogrudan')
  const notice = pane().getByText('Dış adres önizlemede açılmaz: example.com')
  for (const js of ['document.querySelector("#dis").click()', 'document.querySelector("#yon").click()', 'location.href = "https://example.com/b"', 'window.open("https://example.com/c")', 'location.href = "file:///C:/Windows/win.ini"']) {
    await guest(js)
    if (js.includes('file:')) await page.waitForTimeout(300)
    else { await notice.waitFor(); await button('Kapat').click() }
    assert.equal(await address().inputValue(), here, js)
    assert.equal(await guest('document.querySelector("h1").textContent'), 'Sayfa /dogrudan', js)
  }
  await go('https://example.com')
  // Bildirim sayfanın sağ altını örter; tıklanınca kapanır.
  await page.getByText('Önizleme yalnız bu bilgisayardaki adresleri açar').click()
  await address().blur()
  assert.equal(await address().inputValue(), here)
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1, 'ek pencere açılmaz')
})

test('ekran boyutları sayfanın gerçek genişliğidir, ölçekli sayfada tıklama yerini bulur', async () => {
  await go(String(port))
  await title('Sayfa /')
  const { page } = t
  for (const [name, size] of [['Mobil', [390, 844]], ['Tablet', [820, 1180]], ['Özel boyut', [1024, 768]], ['Masaüstü', [1440]]] as const) {
    await button(/^Ekran boyutu/).click()
    await page.getByRole('menuitemradio', { name }).click()
    await until(async () => (await guest<number[]>('[innerWidth, innerHeight]')).every((n, i) => size[i] === undefined || n === size[i]))
  }
  const box = (await page.locator('webview').boundingBox())!
  const [x, y, width] = await guest<number[]>('(() => { const r = document.querySelector("button").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, innerWidth] })()')
  await page.mouse.click(box.x + x! * box.width / width!, box.y + y! * box.width / width!)
  await until(() => guest('document.querySelector("button").textContent === "basıldı"'))
  await button('Ekran görüntüsünü göreve ekle').click()
  const image = page.locator('.compose-box .chip img')
  await image.waitFor()
  assert.equal(await image.evaluate(async (img: HTMLImageElement) => { await img.decode(); return img.naturalWidth }), 1440)
  await page.getByRole('button', { name: 'onizleme.png: çıkar' }).click()
  await page.locator('.center-tabs').getByRole('button', { name: 'Önizleme', exact: true }).click()
  await button(/^Ekran boyutu/).click()
  await page.getByRole('menuitemradio', { name: 'Pencereye göre' }).click()
})

test('konsol hataları toplanır ve asistana sorulur', async () => {
  const { page } = t
  await go(`localhost:${port}/hata`)
  await title('Sayfa /hata')
  await button(/^Konsol: 1 hata/).click()
  const list = page.getByRole('region', { name: 'Konsol' })
  assert.deepEqual(await list.locator('p').evaluateAll(rows => rows.map(r => [(r as HTMLElement).dataset.level, r.querySelector('code')!.textContent])), [['error', 'hata /hata'], ['warning', 'uyarı']])
  await list.getByRole('button', { name: 'Asistana sor' }).click()
  const input = page.getByLabel('Mesaj', { exact: true })
  await until(async () => /\[hata\] hata \/hata/.test(await input.inputValue()))
  await input.fill('')
  await page.locator('.center-tabs').getByRole('button', { name: 'Önizleme', exact: true }).click()
  assert.equal(await guest('document.querySelector("h1").textContent'), 'Sayfa /hata', 'sekme değişince sayfa yeniden yüklenmez')
  await list.getByRole('button', { name: 'Temizle' }).click()
  await list.waitFor({ state: 'detached' })
})

test('odak sayfadayken kısayollar çalışır, sayfaya tıklayınca menü kapanır, bölme sayfanın üstünden sürüklenir', async () => {
  await go(`localhost:${port}/hata`)
  await title('Sayfa /hata')
  const { page, app } = t
  const press = (keyCode: string, ...modifiers: 'control'[]) => app.evaluate(({ webContents }, input) => { const w = webContents.getAllWebContents().find(w => w.getType() === 'webview')!; w.focus(); w.sendInputEvent({ type: 'keyDown', ...input }); w.sendInputEvent({ type: 'keyUp', ...input }) }, { keyCode, modifiers })
  await press('j', 'control')
  await page.getByRole('tab', { name: 'Terminal' }).waitFor()
  await press('j', 'control')
  await page.getByRole('tab', { name: 'Terminal' }).waitFor({ state: 'detached' })
  const before = seen.length
  await press('F5')
  await until(() => seen.length > before)
  await title('Sayfa /hata')
  await button('Önizleme işlemleri').click()
  await page.getByRole('menuitem', { name: 'Tarayıcıda aç' }).waitFor()
  const box = (await page.locator('webview').boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.getByRole('menu').waitFor({ state: 'detached' })
  const left = page.locator('aside.left')
  const wide = (await left.boundingBox())!
  await page.mouse.move(wide.x + wide.width, 400)
  await page.mouse.down()
  await page.mouse.move(wide.x + wide.width + 40, 400, { steps: 4 })
  await page.mouse.move(wide.x + wide.width + 90, 400, { steps: 4 })
  await page.mouse.up()
  assert.ok(Math.abs((await left.boundingBox())!.width - wide.width - 90) <= 8, 'bölme fareyi izler')
})

test('sunucu kapalıyken sebep görünür, açılınca yeniden dene çalışır; proje değişince sayfa kapanır', async () => {
  const { page } = t
  const late = http.createServer((_, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<h1>Geç açıldı</h1>') }).listen(0)
  const { port: free } = late.address() as AddressInfo
  await new Promise(done => late.close(done))
  await go(`localhost:${free}`)
  await pane().getByText('Sunucu yanıt vermiyor').waitFor()
  assert.equal(await button('Ekran görüntüsünü göreve ekle').isDisabled(), true)
  await new Promise<void>(done => { late.listen(free, () => done()) })
  await button('Yeniden dene').click()
  await title('Geç açıldı')
  await pane().getByText('Sayfa açılamadı').waitFor({ state: 'detached' })
  late.close()
  late.closeAllConnections()
  await t.app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }) }, fs.mkdtempSync(path.join(t.dir, 'ikinci-')))
  await page.getByRole('button', { name: /^Deneme Projesi/ }).first().click()
  await page.getByRole('menuitem', { name: 'Klasör aç' }).click()
  await page.getByRole('heading', { name: /^ikinci-/ }).waitFor()
  assert.equal(await page.locator('webview').count(), 0)
  assert.deepEqual(t.errors.filter(e => !/GUEST_VIEW_MANAGER_CALL/.test(e)), [])
})

test('yerel site ararken proje değişirse bulunan site yeni projede açılmaz', async () => {
  const { page, app } = t
  // İlk aramanın yanıtı proje değiştikten sonra gelir, sonraki arama boş döner.
  await app.evaluate(({ ipcMain, dialog }, folder) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...input: unknown[]) => unknown> })._invokeHandlers
    const real = handlers.get('trio')!
    const found = [[{ url: 'http://localhost:9/eski', title: 'Eski' }], []]
    handlers.set('trio', async (...input) => {
      if (input[1] !== 'preview.servers') return real(...input)
      const value = found.shift()
      if (value?.length) await new Promise<void>(done => { Object.assign(globalThis, { answer: done }) })
      return { ok: true, value }
    })
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  }, fs.mkdtempSync(path.join(t.dir, 'ucuncu-')))
  const open = page.getByRole('button', { name: 'Önizleme', exact: true }).first()
  await open.click()
  await page.getByText('Yerel site aranıyor').waitFor()
  await page.locator('.project-switch').click()
  await page.getByRole('menuitem', { name: 'Klasör aç' }).click()
  await page.getByRole('heading', { name: /^ucuncu-/ }).waitFor()
  await app.evaluate(() => (globalThis as unknown as { answer: () => void }).answer())
  await page.evaluate(() => window.trio.call('app.info'))
  await open.click()
  await address().waitFor()
  assert.equal(await address().inputValue(), '')
  assert.equal(await page.locator('webview').count(), 0)
})
