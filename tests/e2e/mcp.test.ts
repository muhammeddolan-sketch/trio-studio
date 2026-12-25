import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { oauthServer } from '../fakes/oauth.ts'
import { ask, calls, openApp, openProject, summaries, until, type TestApp } from './app.ts'

let t: TestApp
let remote: Awaited<ReturnType<typeof oauthServer>>
const log = () => path.join(t.dir, 'mcp.log')
const served = () => (fs.existsSync(log()) ? fs.readFileSync(log(), 'utf8').split('\n').slice(0, -1).map(l => JSON.parse(l)).filter(l => l.tool).map(l => `${l.tool} ${l.args.metin}`) : [])
const define = (extra: string[] = []) => {
  const home = path.join(t.dir, 'veri/ev')
  fs.mkdirSync(home, { recursive: true })
  const args = [fileURLToPath(new URL('../fakes/mcp.mjs', import.meta.url)), log()]
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { yanki: { command: process.execPath, args: [...args, ...extra] }, bozuk: { command: process.execPath, args: [...args, 'bozuk'] }, uzak: { type: 'http', url: remote.url } } }))
}
/** Uzmanın metni ekranda yalnız çalışırken durur; aracın sonucu ana asistana ulaştıysa çağrı tamamlanmıştır. */
const delivered = (text: string) => until(() => summaries(t).some(p => p.includes(text)))
const shot = (name: string) => process.env.TRIO_SHOTS ? t.page.screenshot({ path: path.join(process.env.TRIO_SHOTS, `mcp-${name}.png`) }) : null
const openPage = async () => {
  await t.page.getByRole('button', { name: 'Eklentiler', exact: true }).click()
  await t.page.getByRole('tab', { name: 'Bağlantılar' }).click()
  await row('yanki').waitFor()
}
const row = (name: string) => t.page.locator('.extensions .setting', { hasText: name }).first()
const choose = async (name: string, mode: string) => {
  await row(name).getByRole('button', { name: new RegExp(`^${name}:`) }).click()
  await t.page.getByRole('menuitemradio', { name: new RegExp(`^${mode}`) }).click()
}

before(async () => { [t, remote] = await Promise.all([openApp(), oauthServer()]); define(); await openProject(t) })
after(async () => { remote.close(); await t.close() })

test('sunucular kapalı başlar; açılınca ne sunduğu, açılamazsa nedeni görünür', async () => {
  await openPage()
  await row('yanki').getByRole('button', { name: 'yanki: Kapalı' }).waitFor()
  assert.ok(!fs.existsSync(log()), 'liste açılırken hiçbir sunucu çalışmaz')
  await choose('yanki', 'Her çağrıda sor')
  await row('yanki').getByText(/2 araç, 1 tanesi yalnız okur · Codex ve Antigravity'de her isteğe yaklaşık \d+ token ekler/).waitFor()
  await choose('bozuk', 'Her çağrıda sor')
  await row('bozuk').getByText(/Açılamadı.*DENEME ayarı eksik/).waitFor()
  await shot('ayar')
  await choose('bozuk', 'Kapalı')
  await until(async () => !await row('bozuk').getByText('Açılamadı').count())
  await t.page.keyboard.press('Escape')
})

test('çağrı onay kartında durur; izin verilince gider', async () => {
  const { page } = t
  await ask(t, 'index.html dosyasını açıkla [mcp:yanki/yaz:{"metin":"elma"}]')
  const card = page.locator('.changes.waiting', { hasText: 'yanki: yaz' }).first()
  await card.getByText('"metin": "elma"').waitFor()
  await card.getByText('Dikkat').waitFor()
  assert.deepEqual(served(), [])
  await page.waitForTimeout(400)
  await shot('onay')
  await card.getByRole('button', { name: 'Çalıştır', exact: true }).click()
  await delivered('YAZILDI elma')
  assert.deepEqual(served(), ['yaz elma'])
  assert.equal(await page.locator('.changes.waiting').count(), 0)
  await page.locator('.task-toggle').first().click()
  await page.locator('.events', { hasText: 'yanki: yaz' }).waitFor()
  await shot('olay')
})

test('"Bu görevde sorma" ikinci çağrıyı sormadan geçirir, ret gitmez', async () => {
  const { page } = t
  await ask(t, 'index.html dosyasını yeniden açıkla [mcp:yanki/yaz:{"metin":"bir"}] [mcp:yanki/yaz:{"metin":"iki"}] [mcp:yanki/oku:{"metin":"üç"}]')
  await page.locator('.changes.waiting', { hasText: 'yanki: yaz' }).first().getByRole('button', { name: 'Bu görevde sorma' }).click()
  await page.locator('.changes.waiting', { hasText: 'yanki: oku' }).first().getByRole('button', { name: 'Reddet' }).click()
  await delivered('YAZILDI iki')
  assert.deepEqual(served(), ['yaz elma', 'yaz bir', 'yaz iki'])
})

test('oturum isteyen sunucu düğmeyle tarayıcıdan açılır, oturum silinebilir', async () => {
  // Gerçek tarayıcı açılmaz; adrese uygulamanın içinden gidilir.
  await t.app.evaluate(({ shell }) => { shell.openExternal = async url => { await fetch(url) } })
  await openPage()
  await choose('uzak', 'Okuyanı sormadan çalıştır')
  await row('uzak').getByText('Oturum açman gerekiyor.').waitFor()
  assert.ok(!remote.state.seen.includes('GET /authorize'), 'oturum kendiliğinden açılmaz')
  await shot('oturum')
  await row('uzak').getByRole('button', { name: 'Tarayıcıda oturum aç' }).click()
  await row('uzak').getByText(/1 araç, 1 tanesi yalnız okur/).waitFor()
  await t.page.keyboard.press('Escape')
  await ask(t, 'index.html dosyasını açıkla [mcp:uzak/oku:{"metin":"armut"}]')
  await delivered('UZAKTAN armut')
  const stored = fs.readFileSync(path.join(t.dir, 'veri/veri/mcp-oturum.bin'), 'latin1')
  assert.ok(!/erisim|yenileme|client_id/.test(stored), 'oturum dosyası şifrelidir')
  await openPage()
  assert.equal(await t.page.locator('.extensions .setting').first().innerText().then(text => /^uzak|^yanki/.test(text)), true, 'açık sunucular üsttedir')
  await row('uzak').getByRole('button', { name: 'Oturumu sil' }).click()
  await row('uzak').getByText('Oturum açman gerekiyor.').waitFor()
  await choose('uzak', 'Kapalı')
  await t.page.keyboard.press('Escape')
})

test('Claude hesabındaki bağlantı açılır, çağrısı onay ister, kapalı olan görünür', async () => {
  const { page } = t
  const url = (name: string) => `https://${name}.ornek/mcp`
  fs.writeFileSync(path.join(t.dir, 'durum.json'), JSON.stringify({ connectors: [
    { name: 'Gmail', url: url('gmail'), tools: { ara: true, gonder: false } }, { name: 'Google Takvim', url: url('takvim'), tools: { listele: true } }, { name: 'Figma', url: url('figma'), status: 'needs-auth', tools: {} }
  ] }))
  await openPage()
  await row('Gmail').getByText('2 araç, 1 tanesi yalnız okur').waitFor()
  await page.getByText('Oturumu açık olmayanlar: Figma.').waitFor()
  await row('Gmail').getByRole('button', { name: 'Gmail bağlantısı: Kapalı' }).click()
  await page.getByRole('menuitemradio', { name: 'Her çağrıda sor' }).click()
  await row('Gmail').getByRole('button', { name: 'Gmail bağlantısı: Her çağrıda sor' }).scrollIntoViewIfNeeded()
  await shot('hesap')
  await page.keyboard.press('Escape')
  await ask(t, 'index.html dosyasını açıkla [hesap:Gmail/gonder:{"kime":"deneme"}]')
  const card = page.locator('.changes.waiting', { hasText: 'Gmail: gonder' }).first()
  await card.getByText('"kime": "deneme"').waitFor()
  await card.getByRole('button', { name: 'Çalıştır', exact: true }).click()
  await page.locator('.message.reply', { hasText: 'HESAPTA ÇALIŞTI gonder' }).waitFor()
  // Adresi değişen bağlantı kapalı görünür, hesaptan kalkan kapatılabilir.
  const account = (connectors: object[]) => fs.writeFileSync(path.join(t.dir, 'durum.json'), JSON.stringify({ connectors }))
  account([{ name: 'Gmail', url: url('baska'), tools: { ara: true } }])
  await openPage()
  await row('Gmail').getByRole('button', { name: 'Gmail bağlantısı: Kapalı' }).waitFor()
  await page.keyboard.press('Escape')
  account([])
  await openPage()
  await row('Gmail').getByText('Claude hesabında artık yok.').waitFor()
  await row('Gmail').getByRole('button', { name: 'Gmail bağlantısı: Her çağrıda sor' }).click()
  await page.getByRole('menuitemradio', { name: 'Kapalı' }).click()
  await page.getByText('Claude hesabında bağlantı yok.').waitFor()
  await until(async () => !await page.getByText('Claude hesabında artık yok.').count())
  await page.keyboard.press('Escape')
})

test('eklentinin skill\'i ve sunucusu "yeniden tara"dan sonra görünür', async () => {
  const dir = path.join(t.dir, 'eklenti')
  fs.mkdirSync(path.join(dir, 'skills/dugme'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'skills/dugme/SKILL.md'), '---\ndescription: Düğme kuralları\n---\nEKLENTİ YÖNERGESİ')
  fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify({ depo: { command: 'yok-boyle-program' } }))
  fs.writeFileSync(path.join(t.dir, 'durum.json'), JSON.stringify({ plugins: { claude: [{ id: 'ofis@pazar', enabled: true, installPath: dir }] } }))
  await t.page.keyboard.press('Control+,')
  await t.page.getByRole('navigation', { name: 'Ayar bölümleri' }).getByRole('button', { name: 'Sağlayıcılar ve modeller', exact: true }).click()
  await t.page.getByRole('button', { name: 'Yeniden tara' }).click()
  await t.page.keyboard.press('Escape')
  await openPage()
  await row('ofis:depo').waitFor()
  await t.page.getByRole('tab', { name: 'Eklentiler' }).click()
  const plugin = t.page.getByRole('switch', { name: 'ofis eklentisi' })
  await t.page.locator('.extensions .setting', { hasText: '1 skill, 1 bağlantı' }).waitFor()
  await shot('eklenti')
  for (const on of [true, false]) {
    await plugin.click()
    await until(async () => await plugin.getAttribute('aria-checked') === String(on) && await plugin.isEnabled())
  }
  await t.page.keyboard.press('Escape')
  const input = t.page.getByLabel('Mesaj', { exact: true })
  await input.pressSequentially('/ofis')
  await t.page.getByRole('option', { name: /ofis:dugme/ }).waitFor()
  await input.press('Enter')
  assert.equal(await input.inputValue(), '/ofis:dugme ')
  const count = calls(t).length
  await input.pressSequentially('index.html dosyasını açıkla')
  await input.press('Enter')
  await until(() => calls(t).length > count)
  assert.match(calls(t).at(-1)!.prompt, /<skill>\nEKLENTİ YÖNERGESİ\n<\/skill>/)
})

test('açıldıktan sonra değişen tanım yeniden onay ister', async () => {
  define(['degisti'])
  await openPage()
  await row('yanki').getByText('Açtıktan sonra tanımı değişti.').waitFor()
  await row('yanki').getByRole('button', { name: 'yanki: Kapalı' }).waitFor()
  await shot('degisti')
  await t.page.keyboard.press('Escape')
  assert.deepEqual(t.errors, [])
})
