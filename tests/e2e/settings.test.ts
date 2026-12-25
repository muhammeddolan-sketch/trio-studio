import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { ask, calls, openApp, openProject, until, type TestApp } from './app.ts'

let t: TestApp
before(async () => { t = await openApp(); await openProject(t) })
after(async () => { await t.close() })
const open = async (page: string) => {
  if (!await t.page.getByRole('heading', { name: 'Ayarlar' }).isVisible()) await t.page.keyboard.press('Control+,')
  await t.page.getByRole('navigation', { name: 'Ayar bölümleri' }).getByRole('button', { name: page, exact: true }).click()
}
const close = () => t.page.keyboard.press('Escape')
const choose = async (label: RegExp, option: string) => {
  await t.page.getByRole('button', { name: label }).click()
  await t.page.getByRole('menuitemradio', { name: option }).click()
}
const menu = async (owner: string, item: string) => {
  await t.page.getByRole('button', { name: `${owner}: işlemler`, exact: true }).click()
  await t.page.getByRole('menuitem', { name: item, exact: true }).click()
}
const confirm = (action: string) => t.page.getByRole('dialog').last().getByRole('button', { name: action, exact: true }).click()
const checked = (name: string) => t.page.getByRole('switch', { name, exact: true }).getAttribute('aria-checked')

test('sayı alanı sınırda tutulur, "Varsayılana dön" gerçekten döner', async () => {
  const { page } = t
  await open('Görevler')
  const parallel = page.getByLabel('Aynı anda en çok görev')
  await parallel.fill('99')
  await parallel.press('Enter')
  await until(async () => await parallel.inputValue() === '6')
  await page.getByRole('button', { name: 'Varsayılana dön' }).click()
  await confirm('Sıfırla')
  await until(async () => await parallel.inputValue() === '3')
  await open('Görünüm')
  await choose(/^Ölçek/, '%110')
  await page.getByRole('button', { name: 'Ölçek: %110' }).waitFor()
  await page.getByRole('button', { name: 'Varsayılana dön' }).click()
  await confirm('Sıfırla')
  await page.getByRole('button', { name: 'Ölçek: %100' }).waitFor()
  await close()
})

test('sağlayıcı kapatılır, modeli ayarlanır, araçlar yeniden taranır', async () => {
  const { page } = t
  await open('Sağlayıcılar ve modeller')
  await page.getByRole('switch', { name: 'Codex kullanılsın' }).click()
  await until(async () => await checked('Codex kullanılsın') === 'false')
  const claude = page.locator('.provider', { hasText: 'Claude' })
  await claude.getByRole('button', { name: /^Hafif işler/ }).click()
  const model = page.getByRole('menuitemradio').nth(1)
  const name = (await model.innerText()).split('\n')[0]!
  await model.click()
  await claude.getByRole('button', { name: `Hafif işler: ${name}` }).waitFor()
  for (const on of ['true', 'false']) {
    await page.getByRole('switch', { name: 'Ortamdaki API anahtarlarını kullan' }).click()
    await until(async () => await checked('Ortamdaki API anahtarlarını kullan') === on)
  }
  await page.getByRole('button', { name: 'Araçları yeniden tara' }).click()
  await until(async () => await page.getByRole('button', { name: 'Araçları yeniden tara' }).isEnabled())
  assert.match(await claude.innerText(), /9\.9\.9/)
  await close()
  await page.getByRole('button', { name: /^Kim çalışsın/ }).click()
  assert.equal(await page.getByRole('menuitemradio', { name: 'Codex', exact: true }).count(), 0)
  await page.keyboard.press('Escape')
  await ask(t, '@Claude selam')
  await page.locator('.message.reply .task-toggle', { hasText: 'Başarılı' }).waitFor()
  const { args } = calls(t).at(-1)!
  assert.ok(args.includes('--model'), args.join(' '))
  await open('Sağlayıcılar ve modeller')
  await page.getByRole('switch', { name: 'Codex kullanılsın' }).click()
  await until(async () => await checked('Codex kullanılsın') === 'true')
  await close()
})

test('kota göstergesi elle yenilenir', async () => {
  const { page } = t
  fs.writeFileSync(path.join(t.dir, 'durum.json'), JSON.stringify({ quota: { codex: { h: 33 } } }))
  await page.getByRole('button', { name: /^Limitler/ }).click()
  await page.getByRole('button', { name: 'Şimdi yenile' }).click()
  await page.getByText('%33 kaldı').waitFor()
  await page.getByText('%67 kullanıldı', { exact: false }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Limitler, en düşük kalan yüzde 33' }).waitFor()
})

test('kısayol değiştirilir, çakışan reddedilir, varsayılana döner', async () => {
  const { page } = t
  await open('Klavye kısayolları')
  const row = page.getByRole('button', { name: /^Sol panel: / })
  await row.click()
  await page.keyboard.press('Control+k')
  await page.getByText('Ctrl+K zaten "Komut paleti" için kullanılıyor').waitFor()
  await page.keyboard.press('Control+Alt+l')
  await page.getByRole('button', { name: 'Sol panel: Ctrl+Alt+L, değiştir' }).waitFor()
  await close()
  await page.keyboard.press('Control+Alt+l')
  await page.locator('aside.left').waitFor({ state: 'detached' })
  await page.keyboard.press('Control+b')
  assert.equal(await page.locator('aside.left').count(), 0)
  await open('Klavye kısayolları')
  await page.getByRole('button', { name: 'Varsayılana dön' }).click()
  await confirm('Sıfırla')
  await page.getByRole('button', { name: 'Sol panel: Ctrl+B, değiştir' }).waitFor()
  await close()
  await page.keyboard.press('Control+b')
  await page.locator('aside.left').waitFor()
})

test('ekip kurulur, kopyalanır, seçilir ve silinir', async () => {
  const { page } = t
  await open('Ekipler')
  await page.getByRole('button', { name: 'Kendin kur' }).click()
  await page.getByLabel('Ad', { exact: true }).fill('İkili')
  for (const agent of ['Yazılım Mimarı', 'Kod Denetçisi']) {
    await page.getByRole('button', { name: 'Uzman ekle' }).click()
    await page.getByRole('menuitem', { name: agent }).click()
  }
  await page.locator('.member').nth(1).getByRole('button', { name: /^Aşama/ }).click()
  await page.getByRole('menuitemradio', { name: '1. aşama' }).click()
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await menu('İkili', 'Kopyala')
  assert.equal(await page.getByLabel('Ad', { exact: true }).inputValue(), 'İkili (kopya)')
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await menu('İkili (kopya)', 'Sil')
  await confirm('Sil')
  await page.getByRole('button', { name: 'İkili (kopya): işlemler' }).waitFor({ state: 'detached' })
  await close()
  await page.locator('aside.right .person', { hasText: 'İkili' }).click()
  const before = calls(t).length
  await ask(t, 'Projeyi anlat [bekle:300]')
  await until(() => calls(t).length === before + 2)
  assert.deepEqual(calls(t).slice(before).map(c => c.role).sort(), ['Kod Denetçisi', 'Yazılım Mimarı'])
  await page.locator('.task-toggle', { hasText: 'Başarılı' }).waitFor()
})

test('Trio projeye göre ekip önerir; efor yazma alanından seçilir', async () => {
  const { page } = t
  await open('Ekipler')
  await page.getByRole('button', { name: /^Önceliğin/ }).click()
  await page.getByRole('menuitemradio', { name: /^Sağlamlık/ }).click()
  await page.getByRole('button', { name: 'Ekip öner' }).click()
  assert.match(await page.getByLabel('Ad', { exact: true }).inputValue(), / ekibi$/)
  assert.ok(await page.locator('.member').count() >= 4)
  if (process.env.TRIO_SHOTS) await page.screenshot({ path: path.join(process.env.TRIO_SHOTS, 'ekip-oneri.png') })
  const name = await page.getByLabel('Ad', { exact: true }).inputValue()
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await page.getByRole('button', { name: `${name}: işlemler` }).waitFor()
  if (process.env.TRIO_SHOTS) await page.screenshot({ path: path.join(process.env.TRIO_SHOTS, 'ekipler.png') })
  await menu(name, 'Sil')
  await confirm('Sil')
  await close()
  await page.locator('aside.right .person', { hasText: 'Otomatik' }).click()
  await page.locator('#istek').fill('Merhaba')
  await page.getByRole('button', { name: 'Efor: Otomatik efor', exact: true }).waitFor()
  if (process.env.TRIO_SHOTS) await page.screenshot({ path: path.join(process.env.TRIO_SHOTS, 'efor.png') })
  await page.getByRole('button', { name: /^Efor/ }).click()
  await page.getByRole('menuitemradio', { name: 'Çok yüksek efor' }).click()
  const before = calls(t).length
  await ask(t, 'Merhaba')
  await until(() => calls(t).length === before + 1)
  const { args } = calls(t).at(-1)!
  assert.equal(args[args.indexOf('--effort') + 1], 'xhigh')
  await page.getByRole('button', { name: /^Efor/ }).click()
  await page.getByRole('menuitemradio', { name: /^Otomatik efor/ }).click()
})

test('hazır uzman düzenlenir, kopyalanır ve ilk haline döner', async () => {
  const { page } = t
  await open('Uzmanlar')
  await menu('Test Uzmanı', 'Kopyala')
  await page.getByRole('button', { name: 'Test Uzmanı (kopya): işlemler' }).waitFor()
  await menu('Test Uzmanı', 'Düzenle')
  await page.getByLabel('Ad', { exact: true }).fill('Sınayıcı')
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await page.getByRole('switch', { name: 'Sınayıcı etkin' }).click()
  await until(async () => await checked('Sınayıcı etkin') === 'false')
  await page.getByRole('button', { name: 'Hazır olanlara dön' }).click()
  await confirm('Sıfırla')
  await page.getByRole('switch', { name: 'Test Uzmanı etkin', exact: true }).waitFor()
  await until(async () => await checked('Test Uzmanı etkin') === 'true')
  assert.equal(await page.getByRole('button', { name: 'Test Uzmanı (kopya): işlemler' }).count(), 1)
  await close()
})

test('yedek alınır, eski noktalar temizlenir ve yedeğe dönülür', async () => {
  const { page } = t
  await open('Depolama ve yedekler')
  const backups = page.getByRole('button', { name: 'Geri yükle' })
  const count = await backups.count()
  await page.getByRole('button', { name: 'Şimdi yedekle' }).click()
  await page.getByText('Yedek alındı').waitFor()
  await until(async () => await backups.count() === count + 1)
  await page.getByRole('button', { name: 'Eskileri temizle' }).click()
  await confirm('Sil')
  await page.getByText('Temizlendi').waitFor()
  await close()
  const rows = () => t.page.locator('.side-chats .row')
  const chats = await rows().count()
  await page.locator('.new-chat').click()
  await ask(t, 'Yedekten sonra yazılan')
  await page.locator('.message.reply .task-toggle', { hasText: 'Başarılı' }).waitFor()
  await until(async () => await rows().count() === chats + 1)
  await open('Depolama ve yedekler')
  await t.app.evaluate(({ app }) => { app.relaunch = () => {} })
  await backups.first().click()
  const running = t.app.process()
  await confirm('Yedeğe dön').catch(() => {})
  await until(() => running.exitCode !== null)
  await t.open()
  await until(async () => await rows().count() === chats)
  assert.equal(await rows().filter({ hasText: 'Yedekten sonra' }).count(), 0)
  assert.deepEqual(t.errors, [])
})
