import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { ask, openApp, openProject, until, type TestApp } from './app.ts'

let t: TestApp
const read = (rel: string) => fs.readFileSync(path.join(t.project, rel), 'utf8')
before(async () => { t = await openApp(); await openProject(t) })
after(async () => { await t.close() })

test('Enter gönderir, Shift+Enter satır açar, boş mesaj gitmez', async () => {
  const input = t.page.getByLabel('Mesaj', { exact: true })
  assert.equal(await t.page.getByRole('button', { name: 'Gönder' }).isDisabled(), true)
  await input.press('Enter')
  assert.equal(await t.page.locator('.message').count(), 0)
  await input.pressSequentially('Merhaba')
  await input.press('Shift+Enter')
  assert.equal(await input.inputValue(), 'Merhaba\n')
  await input.press('Enter')
  await t.page.getByText('Sohbet Asistanı yanıtı').waitFor()
  assert.equal(await input.inputValue(), '')
})

test('kod isteği canlı izlenir, dosyaya yazılır ve geri alınır', async () => {
  await ask(t, 'src/giris.css rengini değiştir [yaz:src/giris.css=.giris { color: green }] [bekle:1200]')
  await t.page.locator('.task-now', { hasText: 'Düzenledi' }).waitFor()
  assert.equal(read('src/giris.css'), '.giris { color: red }\n', 'araç kopyada çalışırken projeye dokunulmaz')
  const undo = t.page.getByRole('button', { name: 'Geri al', exact: true })
  await undo.waitFor()
  assert.equal(read('src/giris.css').trim(), '.giris { color: green }')
  await undo.click()
  await t.page.getByRole('dialog').getByRole('button', { name: 'Geri al', exact: true }).click()
  await t.page.getByText('1 dosya geri alındı').waitFor()
  assert.equal(read('src/giris.css'), '.giris { color: red }\n')
})

test('süren görev durdurulur ve proje değişmez', async () => {
  await ask(t, 'index.html başlığını düzelt [yaz:index.html=bozuk] [bekle:20000]')
  await t.page.locator('.task-now', { hasText: 'Düzenledi' }).waitFor()
  await t.page.getByRole('button', { name: 'Durdur' }).first().click()
  await t.page.getByText('İptal edildi', { exact: true }).waitFor()
  assert.match(read('index.html'), /Giriş/)
})

test('mesaj düzenlenince sonrası arşive kopyalanır', async () => {
  const first = t.page.locator('.message.user').first()
  await first.hover()
  await first.getByRole('button', { name: 'Düzenle ve yeniden gönder' }).click()
  await t.page.getByLabel('Mesajı düzenle').fill('Selam')
  await t.page.getByLabel('Mesajı düzenle').press('Enter')
  await t.page.waitForFunction(() => document.querySelectorAll('.message').length === 2 && document.querySelector('.message.reply .md'))
  await t.page.getByRole('button', { name: /^Arşiv \(1\)/ }).waitFor()
})

test('yanıttaki bağlantı tarayıcıya gider, kod kopyalanır, ham HTML çalışmaz', async () => {
  const { page } = t
  await t.app.evaluate(({ shell }) => { shell.openExternal = async url => { Object.assign(globalThis, { acilan: url }) } })
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { document.title = text } })
  await page.locator('.new-chat').click()
  await ask(t, 'Selam [metin:https://ornek.test/yol] [metin:<b id="ham">kalın</b>] [metin:```js\nconst a = 1\n```]')
  const reply = page.locator('.message.reply').last()
  await reply.getByRole('link', { name: 'https://ornek.test/yol' }).click()
  await until(async () => await t.app.evaluate(() => (globalThis as { acilan?: string }).acilan) === 'https://ornek.test/yol')
  assert.equal(await page.locator('#ham').count(), 0)
  await reply.locator('.code').getByRole('button', { name: 'Kopyala' }).click()
  await until(async () => (await page.title()).trim() === 'const a = 1')
  assert.match(page.url(), /^app:\/\/trio\//)
})

test('sayfaya sızan satır içi betik CSP ile engellenir', async () => {
  const html = await t.page.evaluate(async () => {
    const el = document.createElement('div')
    el.innerHTML = '<img src=x onerror="window.sizdi=1">'
    document.body.append(el)
    await new Promise(r => setTimeout(r, 200))
    el.remove()
    return 'sizdi' in window
  })
  assert.equal(html, false)
  // Engelin kendisi konsola yazılır; başka hata olmamalı.
  assert.ok(t.errors.splice(0).every(e => /Content Security Policy|ERR_|404/.test(e)))
})

test('taslak, sohbet ve proje yeniden açılışta durur', async () => {
  await t.page.getByLabel('Mesaj', { exact: true }).fill('yarım kalan taslak')
  await t.page.waitForTimeout(700)
  await t.restart()
  assert.equal(await t.page.getByLabel('Mesaj', { exact: true }).inputValue({ timeout: 10_000 }), 'yarım kalan taslak')
  await t.page.locator('.message.user', { hasText: 'Selam' }).first().waitFor()
  assert.deepEqual(t.errors, [])
})

test('yapılacaklar listesi canlı ilerler, denetim ayrı iş olarak görünür', async () => {
  const set = (value: boolean) => t.page.evaluate(v => (window as any).trio.call('settings.set', { key: 'tasks.crossReview', value: v }), value)
  await set(true)
  try {
    await t.page.getByLabel('Mesaj', { exact: true }).fill('src/giris.css rengini düzelt [liste:Dosyayı oku|Rengi değiştir|Sonucu denetle] [yaz:src/giris.css=.giris { color: blue }] [bekle:2500]')
    await t.page.getByText(/^Sonra .+ denetler$/).waitFor()
    await t.page.getByLabel('Mesaj', { exact: true }).press('Enter')
    const jobs = t.page.locator('.jobs').last()
    const states = (selector: string) => jobs.locator(selector).evaluateAll(rows => rows.map(r => (r as HTMLElement).dataset.state).join())
    // İlk iş ana asistanın dağıtımıdır; maddeler uzmanın işinin altında durur.
    await until(async () => await jobs.count() && await states('.nested .job') === 'done,now,todo')
    assert.equal(await states(':scope > li > .job'), 'done,now')
    assert.equal(await jobs.locator('.nested .spinner').count(), 1)
    assert.equal(await t.page.getByText(/trio-liste|TRIO-ADIM/).count(), 0)
    if (process.env.TRIO_SHOTS) await t.page.screenshot({ path: `${process.env.TRIO_SHOTS}/liste.png` })
    await until(async () => await jobs.count() && await states(':scope > li > .job') === 'done,done,now')
    assert.equal(await states('.nested .job'), 'done,done,done')
    if (process.env.TRIO_SHOTS) await t.page.screenshot({ path: `${process.env.TRIO_SHOTS}/liste-denetim.png` })
    await t.page.locator('.message').last().getByRole('button', { name: 'Geri al', exact: true }).waitFor()
    assert.equal(await t.page.getByText(/trio-liste|TRIO-ADIM/).count(), 0)
  } finally { await set(false) }
})
