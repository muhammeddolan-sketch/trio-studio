import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { openApp, openProject } from './app.ts'

test('karşılama adımları Hesaplarım sayfasını açar ve tamamlanınca tekrar gösterilmez', async () => {
  const t = await openApp()
  try {
    const { page } = t
    const welcome = page.locator('.welcome')
    const next = welcome.getByRole('button', { name: 'İleri' })
    await welcome.getByText('Trio Studio’ya hoş geldin').waitFor()
    assert.ok(await welcome.getByRole('button', { name: 'Geri' }).isDisabled())
    await next.click()
    await welcome.getByRole('button', { name: 'Hesaplarım' }).click()
    await page.getByRole('heading', { name: 'Yapay zekâ hesapları' }).waitFor()
    await page.getByRole('heading', { name: 'Harici hizmetler' }).waitFor()
    assert.equal(await page.getByRole('button', { name: /kurulum rehberi$/i }).count(), 3)
    await page.keyboard.press('Escape')
    await next.click()
    await welcome.getByText('İlk görevini ver').waitFor()
    await welcome.getByRole('button', { name: 'Tamamla' }).click()
    await welcome.getByText('Hangi projeyle başlayalım?').waitFor()
    await t.restart()
    await t.page.getByText('Hangi projeyle başlayalım?').waitFor()
  } finally {
    await t.close()
  }
})

test('üst çubuktaki Ne eklendi? sürüm notlarını açar', async () => {
  const t = await openApp()
  try {
    const { page } = t
    await page.locator('.titlebar').getByRole('button', { name: 'Ne eklendi?' }).click()
    const dialog = page.getByRole('dialog', { name: 'Ne eklendi?' })
    await dialog.getByRole('heading', { level: 3 }).first().waitFor()
    if (process.env.TRIO_SHOTS) await page.screenshot({ path: path.join(process.env.TRIO_SHOTS, 'ne-eklendi.png') })
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    if (process.env.TRIO_SHOTS) await page.screenshot({ path: path.join(process.env.TRIO_SHOTS, 'ust-cubuk.png') })
    assert.deepEqual(t.errors, [])
  } finally {
    await t.close()
  }
})

test('arka plan görevi etkin projeyi değiştirmeden hedef projede çalışır', async () => {
  const t = await openApp()
  try {
    await openProject(t)
    const { page } = t
    const folder = path.join(t.dir, 'İkinci Proje')
    fs.mkdirSync(folder)
    await t.app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    }, folder)
    await page.locator('.project-switch').click()
    await page.getByRole('menuitem', { name: 'Klasör aç' }).click()
    const active = page.locator('.project-switch', { hasText: 'İkinci Proje' })
    await active.click()
    await page.getByRole('menuitem', { name: 'Tüm projeler' }).click()
    const target = page.locator('.row.project', { hasText: 'Deneme Projesi' })
    await target.getByRole('button', { name: 'Deneme Projesi: işlemler' }).click()
    await page.getByRole('menuitem', { name: 'Arka planda görev gönder' }).click()
    await page.getByLabel('İstek', { exact: true }).fill('Selam [bekle:3000]')
    await page.getByRole('button', { name: 'Gönder', exact: true }).last().click()
    await target.getByText('Çalışıyor (1)').waitFor()
    await page.keyboard.press('Escape')
    await active.waitFor()
  } finally {
    await t.close()
  }
})
