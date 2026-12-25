import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { after, before, test } from 'node:test'
import type { CDPSession } from 'playwright-core'
import { ask, openApp, openProject, resize, type TestApp } from './app.ts'

const scales = [1, 1.25, 1.5, 1.75, 2]
const sizes = [[480, 400], [800, 600], [1024, 768], [1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3840, 2160]] as const
const long = 'cok-uzun-adli-bir-bilesen-dosyasi-'.repeat(3) + 'son.tsx'
const shots = process.env.TRIO_SHOTS

let t: TestApp
let cdp: CDPSession
before(async () => {
  t = await openApp({ [`src/${long}`]: 'export const x = 1\n' })
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@e', ...args], { cwd: t.project, stdio: 'pipe' })
  git('init', '-q')
  git('add', 'README.md')
  git('commit', '-qm', 'ilk')
  await openProject(t)
  await ask(t, `@Codex ${long} dosyasını düzenle [yaz:src/${long}=${'const uzun = 1; '.repeat(20)}] [sil:README.md]`)
  await t.page.getByText('1 dosya onayını bekliyor').waitFor()
  // Hareket kapalıyken son yerleşim hemen oluşur, geçiş süresi beklenmez.
  await t.page.evaluate(() => { document.documentElement.dataset.motion = 'off' })
  cdp = await t.page.context().newCDPSession(t.page)
})
after(async () => { await t.close() })

/** Ekran dışına taşan, üst üste binen veya sıfıra inen denetimleri bulur. Kaydırılan alanın içi sayılmaz. */
const inspect = () => t.page.evaluate(() => {
  const out: string[] = []
  const name = (e: Element) => `${e.tagName.toLowerCase()}.${e.className} "${(e.getAttribute('aria-label') ?? e.textContent ?? '').slice(0, 30)}"`
  const scope = document.querySelector('dialog[open]') ?? document.querySelector('.shell')!
  if (document.documentElement.scrollWidth > innerWidth) out.push(`sayfa yatay taşıyor: ${document.documentElement.scrollWidth}`)
  const clip = (e: Element) => {
    const box = { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
    for (let p = e.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p)
      if (!/auto|scroll/.test(s.overflowX + s.overflowY)) continue
      const r = p.getBoundingClientRect()
      box.left = Math.max(box.left, r.left); box.top = Math.max(box.top, r.top); box.right = Math.min(box.right, r.right); box.bottom = Math.min(box.bottom, r.bottom)
      if (/auto|scroll/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 1) return null
    }
    return box
  }
  for (const e of scope.querySelectorAll('button, textarea, input:not([type=file]), h1, h2')) {
    // Düzenleyicinin yazı kutusu bilerek görünmez.
    if (e.closest('.monaco-editor')) continue
    const r = e.getBoundingClientRect()
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || !r.width || !r.height) continue
    const box = clip(e)
    if (!box) continue
    if (r.left < box.left - 1 || r.right > box.right + 1) out.push(`yatay taşma: ${name(e)} ${Math.round(r.left)}-${Math.round(r.right)} / ${Math.round(box.left)}-${Math.round(box.right)}`)
    const x = (r.left + r.right) / 2
    const y = (r.top + r.bottom) / 2
    // Tam sınırda duran denetimde piksel yuvarlaması komşusunu gösterir.
    if (y < box.top + 1 || y > box.bottom - 1) continue
    const hit = document.elementFromPoint(x, y)
    if (hit && !e.contains(hit) && !hit.contains(e)) out.push(`örtülü: ${name(e)} ← ${name(hit)}`)
  }
  for (const [selector, min] of [['textarea#istek', 24], ['.chat-scroll', 40], ['.settings > section', 60], ['.diff', 40], ['.dialog-body', 50], ['.editor-host', 40], ['.stage', 40]] as const) {
    for (const e of scope.querySelectorAll(selector)) if (e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().height < min) out.push(`çok kısa: ${selector} ${Math.round(e.getBoundingClientRect().height)}`)
  }
  return out
})

for (const scale of scales) test(`%${scale * 100} ölçekte sekiz pencere boyutunda taşma yok`, async () => {
  const problems: string[] = []
  const { page } = t
  // Ekran benzetimi Windows düğmelerinin payını güncellemez; 138 px elle verilir. Gerçek pay son testte ölçülür.
  await page.evaluate(px => { document.querySelector<HTMLElement>('.titlebar')!.style.width = `calc(100% - ${px}px)` }, 138 / scale)
  for (const [w, h] of sizes) {
    const width = Math.round(w / scale)
    const height = Math.round(h / scale)
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    const check = async (view: string) => {
      await page.waitForTimeout(90)
      if (shots) await page.screenshot({ path: `${shots}/${view}-${w}x${h}-${scale}.png` })
      problems.push(...(await inspect()).map(p => `${w}x${h} ${view}: ${p}`))
    }
    await page.waitForTimeout(60)
    if (width < 720) for (const [tab, view] of [['Dosyalar', 'sol'], ['Ekip', 'sag'], ['Değişiklikler', 'alt'], ['Sohbet', 'sohbet']] as const) { await page.locator('.pages').getByRole('button', { name: tab }).click(); await check(view) }
    else await check('ana')
    await page.locator('.titlebar').getByRole('button', { name: 'Ayarlar' }).click()
    await page.locator('.settings > nav').getByRole('button', { name: 'Sağlayıcılar ve modeller' }).click()
    await check('ayarlar')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'İncele', exact: true }).click()
    await check('fark')
    await page.keyboard.press('Escape')
    for (const [query, view] of [['Git: değişiklikler', 'git'], ['Önizleme', 'onizleme'], [`src/${long}`, 'dosya']] as const) {
      await page.keyboard.press(view === 'dosya' ? 'Control+p' : 'Control+k')
      await page.getByRole('combobox', { name: 'Ara' }).fill(query)
      await page.getByRole('option').first().click()
      await page.locator({ git: '.git-head', onizleme: '.stage', dosya: '.view-line' }[view]).first().waitFor()
      await check(view)
      if (view === 'git') await page.keyboard.press('Escape')
    }
    // Bir sonraki boyut sohbetten başlar.
    await page.locator('.center-tabs').getByRole('button', { name: 'Sohbet' }).click()
  }
  assert.deepEqual(problems, [])
})

test('gerçek pencerede en küçük boyut ve %200 yakınlaştırma', async () => {
  await cdp.send('Emulation.clearDeviceMetricsOverride')
  await t.page.evaluate(() => document.querySelector('.titlebar')!.removeAttribute('style'))
  for (const [w, h, scale] of [[480, 400, 1], [480, 400, 2], [1000, 640, 1.5]] as const) {
    await resize(t, w, h, scale)
    if (shots) await t.page.screenshot({ path: `${shots}/gercek-${w}x${h}-${scale}.png` })
    assert.deepEqual(await inspect(), [], `${w}x${h} %${scale * 100}`)
    // Windows'un pencere düğmeleri başlık çubuğundaki denetimlerin üstüne gelmemeli.
    const [right, area] = await t.page.evaluate(() => [Math.max(...[...document.querySelectorAll('.titlebar button')].map(b => b.getBoundingClientRect().right)), (navigator as unknown as { windowControlsOverlay: { getTitlebarAreaRect: () => DOMRect } }).windowControlsOverlay.getTitlebarAreaRect().right])
    assert.ok(right! <= area! + 1, `düğmeler ${right}, sınır ${area}`)
  }
  assert.deepEqual(t.errors, [])
})

test('Güncelle düğmesi yalnız sürüm inince çıkar, dar pencerede pencere düğmelerine binmez', async () => {
  const button = t.page.getByRole('button', { name: 'Güncelle', exact: true })
  await resize(t, 1000, 640, 1)
  assert.equal(await button.count(), 0)
  await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.send('trio:event', { type: 'update', version: '9.9.9' }))
  await button.waitFor()
  for (const [w, h, scale] of [[480, 400, 1], [480, 400, 2], [700, 400, 1], [1000, 640, 1.5], [1000, 640, 1]] as const) {
    await resize(t, w, h, scale)
    if (shots) await t.page.screenshot({ path: `${shots}/guncelle-${w}x${h}-${scale}.png` })
    assert.deepEqual(await inspect(), [], `${w}x${h} %${scale * 100}`)
    const [right, area] = await t.page.evaluate(() => [Math.max(...[...document.querySelectorAll('.titlebar button')].map(b => b.getBoundingClientRect().right)), (navigator as unknown as { windowControlsOverlay: { getTitlebarAreaRect: () => DOMRect } }).windowControlsOverlay.getTitlebarAreaRect().right])
    assert.ok(right! <= area! + 1, `düğmeler ${right}, sınır ${area}`)
  }
  await button.click()
  await t.page.getByText('Hazır güncelleme yok.').waitFor()
})
