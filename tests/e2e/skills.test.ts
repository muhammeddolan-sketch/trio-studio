import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { calls, openApp, openProject, until, type TestApp } from './app.ts'

let t: TestApp
before(async () => {
  t = await openApp({ '.claude/skills/proje-kurali/SKILL.md': '---\ndescription: Projeye özel\n---\nProje kuralı metni' })
  const home = (rel: string, text: string) => { const file = path.join(t.dir, 'veri/ev', rel); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }
  home('.claude/skills/dugme-ustasi/SKILL.md', '---\ndescription: >\n  Düğmeleri\n  güzelleştirir\n---\nDÜĞME YÖNERGESİ')
  home('.agents/skills/elle/SKILL.md', '---\ndescription: Elle çağrılan\ndisable-model-invocation: true\n---\nmetin')
  await openProject(t)
})
after(async () => { await t.close() })

test('"/" ile seçilen skill gösterilir ve göreve gider', async () => {
  const { page } = t
  const input = page.getByLabel('Mesaj', { exact: true })
  await input.pressSequentially('/')
  await page.getByRole('option', { name: /dugme-ustasi/ }).waitFor()
  await page.getByRole('option', { name: /proje-kurali/ }).waitFor()
  assert.ok(await page.getByRole('option', { name: /^\/plan/ }).isVisible(), 'yerleşik komutlar durur')
  await input.fill('/e')
  await until(async () => /^\/elle/.test(await page.getByRole('option').first().innerText()))
  await input.fill('/')
  await input.pressSequentially('usta')
  assert.match(await page.getByRole('option').first().innerText(), /dugme-ustasi\s+Düğmeleri güzelleştirir/)
  await input.press('Enter')
  assert.equal(await input.inputValue(), '/dugme-ustasi ')
  await input.pressSequentially('src/giris.css rengini düzelt [yaz:src/giris.css=yeni]')
  await page.locator('.route', { hasText: 'dugme-ustasi' }).waitFor()
  await input.press('Enter')
  await page.getByRole('button', { name: 'Geri al', exact: true }).waitFor()
  const { prompt } = calls(t).at(-1)!
  assert.match(prompt, /<skill>\nDÜĞME YÖNERGESİ\n<\/skill>/)
  assert.equal(prompt.split('## İstek\n')[1]!.trim(), 'src/giris.css rengini düzelt [yaz:src/giris.css=yeni]', 'istekte "/ad" kalmaz')
  await page.locator('.task-toggle').first().click()
  await page.locator('.events', { hasText: 'Skill verildi' }).waitFor()
})

test('kendiliğinden kullanım Eklentiler ekranından açılır, kapatılınca gitmez', async () => {
  const { page } = t
  const send = async (text: string) => {
    const count = calls(t).length
    await page.getByLabel('Mesaj', { exact: true }).fill(text)
    await page.keyboard.press('Enter')
    await until(() => calls(t).length > count)
    return calls(t).at(-1)!.prompt
  }
  const flip = async (on: boolean) => {
    await page.getByRole('button', { name: 'Eklentiler', exact: true }).click()
    await page.getByText('Yalnız / ile').waitFor()
    if (process.env.TRIO_SHOTS) await page.screenshot({ path: path.join(process.env.TRIO_SHOTS, 'skill-liste.png') })
    await page.getByLabel('Skill ara').fill('proje-')
    const toggle = page.getByRole('switch', { name: 'proje-kurali: kendiliğinden kullanılsın' })
    assert.equal(await page.getByRole('switch').count(), 1, 'arama listeyi daraltır')
    await toggle.click()
    await until(async () => await toggle.getAttribute('aria-checked') === String(on))
    await page.keyboard.press('Escape')
  }
  await flip(true)
  assert.match(await send('index.html dosyasını açıkla'), /## Hazır skill'ler[^]*- proje-kurali: Projeye özel → \.trio-ek\/skill\/proje-kurali\/SKILL\.md/)
  await flip(false)
  assert.ok(!(await send('index.html dosyasını yeniden açıkla')).includes("## Hazır skill'ler"))
  assert.deepEqual(t.errors, [])
})
