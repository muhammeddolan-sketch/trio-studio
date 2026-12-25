import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createHandlers, dispatch, type Desktop } from '../../src/main/ipc/handlers.ts'
import { Projects } from '../../src/main/projects/projects.ts'
import type { Studio } from '../../src/main/services/studio.ts'
import type { Project } from '../../src/shared/types/domain.ts'
import { readText, writeFiles } from '../helpers.ts'
import { studio } from '../studio.ts'

/** Gerçek IPC katmanı; yalnız işletim sistemi uyarısının yanıtı benzetilir. */
async function ready() {
  const s = await studio({ 'src/login.js': 'eski', 'package.json': '{}' })
  const trust = { answer: true, asked: 0 }
  const handlers = createHandlers(s as unknown as Studio, { confirmTrust: async () => { trust.asked++; return trust.answer } } as unknown as Desktop)
  const setAutonomy = (autonomy: string) => dispatch(handlers, 'projects.update', { id: s.project.id, settings: { autonomy } }) as Promise<Project>
  return { ...s, trust, setAutonomy }
}

describe('tam izin (sahte araçlarla)', { concurrency: 4 }, () => {
  it('yalnız uyarı onaylanınca açılır, yeniden başlatmada korunur', async () => {
    const s = await ready()
    s.trust.answer = false
    assert.equal((await s.setAutonomy('full')).settings.autonomy, 'inherit')
    s.trust.answer = true
    assert.equal((await s.setAutonomy('full')).settings.autonomy, 'full')
    await s.setAutonomy('full')
    assert.equal(s.trust.asked, 2, 'açık olan izin yeniden sorulmaz')
    s.projects.update(s.project.id, { settings: { excludes: ['veri/'] } })
    assert.equal(new Projects(s.db, s.bus).get(s.project.id).settings.autonomy, 'full')
  })

  it('izin verilince bekleyen komut çalışır, sonraki görev hiç sormaz', async () => {
    const s = await ready()
    const { id } = s.send('API dosyasını düzelt [istek:echo deneme]', { provider: 'codex' })
    assert.equal((await s.wait(id)).status, 'approval')
    s.trust.answer = false
    await s.setAutonomy('full')
    assert.equal(s.permissions.pending({ taskId: id }).length, 1, 'vazgeçilince soru yerinde kalır')
    s.trust.answer = true
    await s.setAutonomy('full')
    const done = await s.wait(id, 'succeeded', 'failed')
    assert.equal(done.status, 'succeeded', done.error ?? '')
    assert.deepEqual(s.processes.list(s.project.id).map(p => p.command), ['echo deneme'])

    const next = await s.wait(s.send('API dosyasını düzelt [istek:echo iki]', { provider: 'claude' }).id)
    assert.equal(next.status, 'succeeded', next.error ?? '')
    assert.ok(!s.engine.events(next.id).some(e => e.type === 'approval'))
    assert.match(s.calls().at(-1)!.prompt, /tam izin verdi/)
  })

  it('tam izinde sohbet sayılan istek de komutu çalıştırıp sonucuyla yanıtlar; izinsizken komut istemez', async () => {
    const s = await ready()
    const text = 'hadi bakalım ölçüm sende [istek:echo olcum]'
    await s.wait(s.send('hadi bakalım ölçüm sende', { provider: 'codex' }).id)
    assert.doesNotMatch(s.calls().at(-1)!.prompt, /trio-istek/)
    await s.setAutonomy('full')
    const { id } = s.send(text, { provider: 'codex' })
    const task = await s.wait(id, 'succeeded', 'failed', 'approval')
    assert.deepEqual([task.status, task.route.write], ['succeeded', false], task.error ?? '')
    assert.deepEqual(s.processes.list(s.project.id).map(p => p.command), ['echo olcum'], 'bir kez çalışır')
    assert.ok(!s.engine.events(id).some(e => e.type === 'approval'))
    assert.equal(task.steps.length, 2, 'komut sonucu asistana döner')
    const { prompt } = s.calls().at(-1)!
    assert.match(prompt, /trio-istek/)
    assert.match(prompt, /echo olcum/)
    assert.doesNotMatch(prompt, /Kullanıcının kendisinin çalıştıracağı/)
  })

  it('izin verilince bekleyen dosya değişikliği yazılır', async () => {
    const s = await ready()
    await s.setAutonomy('ask')
    const { id } = s.send('API dosyasını düzelt [yaz:src/login.js=yeni]', { provider: 'codex' })
    assert.equal((await s.wait(id)).status, 'approval')
    assert.equal(readText(s.root, 'src/login.js'), 'eski')
    await s.setAutonomy('full')
    assert.equal((await s.wait(id, 'succeeded', 'failed')).status, 'succeeded')
    assert.equal(readText(s.root, 'src/login.js'), 'yeni')
  })

  it('izin verilince bekleyen seçim önerilenle sürer', async () => {
    const s = await ready()
    const { id } = s.send('API dosyasını düzelt [secim]', { provider: 'codex' })
    assert.equal((await s.wait(id)).status, 'approval')
    await s.setAutonomy('full')
    assert.equal((await s.wait(id, 'succeeded', 'failed')).status, 'succeeded')
    assert.match(s.calls().at(-1)!.prompt, /Biçim seçilsin mi\? → JSON/)
  })

  it('bekleyen seçim, başka görevin süren doğrulamasını beklemez', async () => {
    const s = await ready()
    // Doğrulama, test devam.txt dosyasını yazana kadar sürer.
    const command = `node -e "setInterval(()=>{if(require('fs').existsSync('devam.txt'))process.exit(0)},50)"`
    s.projects.update(s.project.id, { settings: { autonomy: 'ask', verify: [{ id: 'v', command, approved: true, auto: true }] } })
    const file = s.send('API dosyasını düzelt [yaz:src/login.js=yeni]', { provider: 'codex' })
    assert.equal((await s.wait(file.id)).status, 'approval')
    const choice = s.send('API dosyasını düzelt [secim]', { provider: 'codex' })
    assert.ok((await s.wait(choice.id)).choice)
    await s.setAutonomy('full')
    assert.equal((await s.wait(choice.id, 'succeeded', 'failed')).status, 'succeeded')
    assert.equal(s.engine.get(file.id).status, 'running', 'doğrulama hâlâ sürüyor')
    writeFiles(s.root, { 'devam.txt': '' })
    assert.equal((await s.wait(file.id, 'succeeded', 'failed')).status, 'succeeded')
  })

  it('Obsidian kaydı yalnız tam izinde sorulmaz, salt okunur projede engellenir', async () => {
    const s = await ready()
    const verdict = async (autonomy: string) => s.permissions.verdict(await s.setAutonomy(autonomy), 'obsidian.write')
    assert.equal(s.settings.get('obsidian.autoWrite'), false)
    for (const autonomy of ['inherit', 'controlled', 'ask', 'custom', 'limited']) assert.equal(await verdict(autonomy), 'ask', autonomy)
    assert.equal(await verdict('full'), 'allow')
    s.settings.set('obsidian.autoWrite', true)
    assert.equal(await verdict('limited'), 'allow', 'otomatik yazma eskisi gibi çalışır')
    assert.equal(await verdict('readonly'), 'deny')
  })

  it('genel yasak tam izinde de geçerlidir, kısıtlı izin bekleyeni kendiliğinden onaylamaz', async () => {
    const s = await ready()
    const { id } = s.send('API dosyasını düzelt [istek:echo deneme]', { provider: 'codex' })
    assert.equal((await s.wait(id)).status, 'approval')
    await s.setAutonomy('limited')
    assert.equal(s.permissions.pending({ taskId: id }).length, 1)
    s.settings.set('permissions.command.run', 'deny')
    await s.setAutonomy('full')
    assert.equal(s.permissions.pending({ taskId: id }).length, 1)
    assert.deepEqual(s.processes.list(s.project.id), [])
  })
})
