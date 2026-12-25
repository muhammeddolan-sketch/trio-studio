import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { ask, calls, openApp, openProject, until, type TestApp } from './app.ts'

// Hatalar gerçekten üretilir: boş PATH, çözülmeyen adlar, bozulmuş dosya. Yalnız araçların yanıtı sahtedir.
/** Dışarı açılan adres ve klasörler tarayıcıya veya Gezgin'e gitmez, burada toplanır. */
const catchOpened = (t: TestApp) => t.app.evaluate(({ shell }) => {
  const opened: string[] = []
  Object.assign(globalThis, { opened })
  shell.openExternal = async url => { opened.push(url) }
  shell.openPath = async file => { opened.push(file); return '' }
})
const opened = (t: TestApp) => t.app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)
const shot = (t: TestApp, name: string) => process.env.TRIO_SHOTS ? t.page.screenshot({ path: path.join(process.env.TRIO_SHOTS, `hata-${name}.png`) }) : null

describe('hata durumları', { concurrency: 3 }, () => {
  it('hiçbir araç yokken neden ve kurulum yolu görünür, elle yazılan yol denenir', async () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'trio-e2e-'))
    const t = await openApp({}, { live: true, env: { USERPROFILE: empty, APPDATA: empty, LOCALAPPDATA: empty, PATH: empty } })
    const { page } = t
    await catchOpened(t)
    await openProject(t)
    const notice = page.locator('.composer .notice')
    await notice.getByText('Claude Code, Codex veya Antigravity bulunamadı').waitFor()
    await ask(t, 'Selam')
    await page.locator('.notice.bad', { hasText: 'Claude kurulu değil veya kapalı' }).waitFor()
    await shot(t, 'arac-yok')
    await notice.getByRole('button', { name: 'Ayarlar' }).click()
    const claude = page.locator('.provider').first()
    assert.equal(await page.locator('.provider', { hasText: 'bulunamadı' }).count(), 3)
    await claude.getByRole('button', { name: 'Nasıl kurulur' }).click()
    await until(async () => (await opened(t)).includes('https://code.claude.com/docs/en/setup'))
    const file = claude.getByLabel('Program yolu')
    await file.fill('C:\\yok\\claude.exe')
    await file.blur()
    await claude.getByText('Bu yolda dosya yok').waitFor()
    await shot(t, 'arac-yolu')
    // Araç yerine sürümünü söyleyen herhangi bir program yeter.
    await file.fill(process.execPath)
    await file.blur()
    await claude.getByText(process.versions.node, { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await notice.waitFor({ state: 'detached' })
    assert.deepEqual(t.errors, [])
    await t.close()
    fs.rmSync(empty, { recursive: true, force: true })
  })

  it('internet yokken görev araca gitmeden duraklar, bağlanınca sürer', async () => {
    const t = await openApp({}, { hosts: 'MAP * ~NOTFOUND' })
    const { page } = t
    await openProject(t)
    await ask(t, 'Selam')
    await page.getByText('İnternet bağlantısı yok. Bağlanınca sürdür').waitFor()
    await shot(t, 'internet-yok')
    assert.equal(calls(t).length, 0)
    await page.getByRole('button', { name: 'Sürdür' }).click()
    await until(async () => await page.getByText('Duraklatıldı').count() > 0 && calls(t).length === 0)
    await t.app.evaluate(({ session }) => { session.defaultSession.resolveHost = async () => ({ endpoints: [] }) })
    await page.getByRole('button', { name: 'Sürdür' }).click()
    await page.locator('.task-toggle', { hasText: 'Başarılı' }).waitFor()
    assert.equal(calls(t).length, 1)
    assert.deepEqual(t.errors, [])
    await t.close()
  })

  it('görev sürerken limit dolar: neden ve yenilenme saati yazar, "Şimdi dene" kotayı yeniden okur', async () => {
    const t = await openApp()
    const { page } = t
    const state = (h: number, fail?: string) => fs.writeFileSync(path.join(t.dir, 'durum.json'), JSON.stringify({ quota: Object.fromEntries(['claude', 'codex', 'antigravity'].map(id => [id, { h, ...(id === 'antigravity' && { w: h }) }])), fail }))
    await openProject(t)
    state(0, 'quota')
    await ask(t, 'Selam')
    const waiting = page.locator('.task-toggle', { hasText: 'Kota bekliyor' })
    await waiting.waitFor()
    await page.getByText(/kotası dolu\. Yenilenme: /).waitFor()
    await shot(t, 'limit')
    const tried = calls(t).length
    await page.getByRole('button', { name: 'Şimdi dene' }).click()
    await page.getByText('Kota yeniden okunuyor').waitFor()
    await page.getByText(/kotası dolu\. Yenilenme: /).waitFor()
    assert.equal(calls(t).length, tried, 'dolu araca yeniden gidilmez')
    state(100)
    await page.getByRole('button', { name: 'Şimdi dene' }).click()
    await page.locator('.task-toggle', { hasText: 'Başarılı' }).waitFor()
    assert.deepEqual(t.errors, [])
    await t.close()
  })

  it('bozuk veritabanı: yedeğe dönülür, yedek de yoksa boş başlanır; bozuk dosya saklanır', async () => {
    const t = await openApp()
    const data = path.join(t.dir, 'veri/veri')
    const spoil = async () => {
      await t.app.close()
      for (const s of ['-wal', '-shm']) fs.rmSync(path.join(data, 'trio.db' + s), { force: true })
      fs.writeFileSync(path.join(data, 'trio.db'), 'bozuk '.repeat(3000))
    }
    const broken = () => fs.readdirSync(data).filter(f => /^trio-bozuk-.*\.db$/.test(f)).length
    await openProject(t)
    await ask(t, 'Selam yedekteki')
    await t.page.locator('.task-toggle', { hasText: 'Başarılı' }).waitFor()
    await t.page.evaluate(() => (window as unknown as { trio: { call: (channel: string) => Promise<unknown> } }).trio.call('storage.backup'))
    await spoil()
    await t.open()
    await catchOpened(t)
    const dialog = t.page.getByRole('dialog', { name: 'Veritabanı bozuktu, yedeğe dönüldü' })
    await dialog.getByText('yedeği açıldı').waitFor()
    await shot(t, 'veritabani')
    await dialog.getByRole('button', { name: 'Klasörü aç' }).click()
    await until(async () => (await opened(t))[0] === data.replaceAll('/', path.sep))
    await t.page.locator('.message.user', { hasText: 'Selam yedekteki' }).waitFor()
    assert.equal(broken(), 1)
    await spoil()
    fs.rmSync(path.join(data, 'yedekler'), { recursive: true })
    await t.open()
    const empty = t.page.getByRole('dialog', { name: 'Veritabanı bozuktu, boş başlandı' })
    await empty.getByRole('button', { name: 'Kapat', exact: true }).last().click()
    await t.page.getByRole('button', { name: 'Klasör aç' }).waitFor()
    assert.equal(broken(), 2)
    assert.deepEqual(t.errors, [])
    await t.close()
  })
})
