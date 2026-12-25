import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { closers, writeFiles } from '../helpers.ts'
import { oauthServer } from '../fakes/oauth.ts'
import { studio } from '../studio.ts'

const id = 'claude:uzak'
/** Tarayıcının yerine geçer: açılan adrese gider, yönlendirmeyi izler. */
const browser = () => { const pages: string[] = []; return { pages, open: (url: string) => { pages.push(url); void fetch(url).catch(() => {}) } } }

async function ready(options?: Parameters<typeof oauthServer>[0]) {
  const [s, remote] = await Promise.all([studio({ 'a.js': '1' }), oauthServer(options)])
  closers.unshift(remote.close)
  writeFiles(path.join(s.dir, 'ev'), { '.claude.json': JSON.stringify({ mcpServers: { uzak: { type: 'http', url: remote.url } } }) })
  await s.mcp.setMode(s.project, id, 'read')
  const check = async (mcp = s.mcp) => { const c = await mcp.check(s.project, id); return [c.signIn, c.signedIn, c.tools] }
  const ask = async () => { const task = await s.wait(s.send('Merhaba [mcp:uzak/oku:{"metin":"elma"}]', { provider: 'claude' }).id); return s.reply(task).content }
  return { ...s, ...remote.state, state: remote.state, check, ask, login: (open: (url: string) => void) => s.mcp.login(s.project, id, open) }
}

describe('MCP oturumu (sunucu ve tarayıcı sahte, oturum kuralları gerçek)', { concurrency: 6 }, () => {
  it('oturum yalnız istenince açılır, şifreli saklanır, yeniden açılışta durur, silinince gider', async () => {
    const s = await ready()
    const web = browser()
    assert.deepEqual(await s.check(), [true, false, 0])
    const plain = await s.wait(s.send('Merhaba', { provider: 'claude' }).id)
    assert.match(String(s.engine.events(plain.id).find(e => e.type === 'warning')!.data.text), /^uzak bağlanamadı: Oturum açman gerekiyor/)
    assert.ok(!s.seen.includes('POST /register'), 'düğmeye basılmadan kayıt açılmaz')
    await s.login(web.open)
    const page = new URL(web.pages[0]!)
    assert.match(page.searchParams.get('redirect_uri')!, /^http:\/\/localhost:\d+\/callback$/)
    assert.deepEqual(await s.check(), [false, true, 1])
    assert.match(await s.ask(), /UZAKTAN elma/)

    const stored = fs.readFileSync(s.accountFile, 'utf8')
    assert.ok(!/erisim|yenileme/.test(stored))
    assert.ok(!/erisim|yenileme/.test(JSON.stringify([s.settings.all(), await s.mcp.list(s.project), await s.mcp.check(s.project, id), s.events, s.calls()])), 'anahtar arayüze, ayara ve araca gitmez')
    assert.ok(!fs.readdirSync(path.join(s.dir, 'veri')).some(f => fs.statSync(path.join(s.dir, 'veri', f)).isFile() && /erisim-|yenileme-/.test(fs.readFileSync(path.join(s.dir, 'veri', f), 'latin1'))), 'anahtar veritabanına girmez')

    const again = s.makeMcp()
    closers.unshift(() => again.stop())
    assert.deepEqual(await s.check(again), [false, true, 1])
    await s.mcp.logout(s.project, id)
    assert.deepEqual(await s.check(), [true, false, 0])
  })

  it('süresi dolan oturum aynı anda gelen isteklerde bir kez yenilenir', async () => {
    const s = await ready()
    await s.login(browser().open)
    await s.check()
    s.access.clear()
    const before = s.seen.length
    assert.deepEqual(await Promise.all([s.check(), s.check(), s.check()]), Array(3).fill([false, true, 1]))
    assert.equal(s.seen.slice(before).filter(x => x === 'POST /token').length, 1)
    s.access.clear()
    assert.deepEqual(await s.check(s.makeMcp()), [false, true, 1], 'yenilenen anahtar da saklanır')
  })

  it('sunucu geçici kapalıysa oturum silinmez, iptal edildiyse yeniden istenir', async () => {
    const s = await ready()
    await s.login(browser().open)
    s.access.clear()
    s.state.down = true
    assert.deepEqual(await s.check(), [false, true, 0])
    s.state.down = false
    assert.deepEqual(await s.check(), [false, true, 1])
    s.access.clear()
    s.refresh.clear()
    assert.deepEqual(await s.check(), [true, false, 0])
  })

  it('reddedilen, sahte yanıtlı, yarım kalan ve kabul edilmeyen deneme oturum bırakmaz', async () => {
    const s = await ready()
    s.state.deny = true
    await assert.rejects(s.login(browser().open), /Oturum açılmadı: access_denied/)
    s.state.deny = false
    // Başka bir sayfa geri dönüş adresini bulsa da durum değerini bilemez.
    let status = 0
    await s.login(async url => {
      const back = new URL(new URL(url).searchParams.get('redirect_uri')!)
      back.search = '?code=sahte&state=sahte'
      status = (await fetch(back)).status
      await fetch(url)
    })
    assert.equal(status, 404)
    assert.deepEqual(await s.check(), [false, true, 1])
    await s.mcp.logout(s.project, id)

    const half = s.login(() => {})
    await new Promise(r => setTimeout(r, 200))
    assert.deepEqual([await s.login(browser().open), await half], [true, false])
    assert.deepEqual(await s.check(), [false, true, 1])

    const closed = await ready({ register: false })
    await assert.rejects(closed.login(() => assert.fail('tarayıcı açılmamalı')), /yalnız kendi tanıdığı uygulamalara/)
  })
})
