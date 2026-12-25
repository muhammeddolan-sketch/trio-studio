import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { providerIds } from '../../src/shared/constants/settings.ts'
import { closers, tempDir } from '../helpers.ts'
import { studio } from '../studio.ts'
import { fakeModel, type Kind } from './model.ts'

// Kurulu gerçek araçlar, limitinin dolduğunu söyleyen sahte model: kota harcamaz. Araç limiti başka sözle anlatmaya başlarsa burada görülür.
describe('görev sürerken dolan limit: gerçek araç, sahte model', { concurrency: true }, () => {
  async function open(full: (kind: Kind) => boolean) {
    const model = await fakeModel(({ kind }) => (full(kind) ? { limit: true } : { text: 'tamam' }))
    closers.unshift(model.close)
    return { ...await studio({ 'a.js': 'let x = 1' }, {}, [fileURLToPath(new URL('./wrapper.mjs', import.meta.url)), '--abone', model.url, tempDir()]), model }
  }
  for (const id of providerIds) it(`${id}: iş öbür araçla biter, dolu araç üstelenmez`, async () => {
    const s = await open(kind => kind === id)
    const task = await s.wait(s.send('a.js dosyasını açıkla', { provider: id }).id)
    const warning = s.engine.events(task.id).filter(e => e.type === 'warning').map(e => String(e.data.text)).join(' | ')
    assert.equal(task.status, 'succeeded', task.error ?? '')
    assert.notEqual(task.steps[0]!.provider, id)
    assert.match(warning, /Kullanım limiti doldu/)
    assert.ok(s.model.seen.filter(x => x.kind === id).length <= 2, `${id} aynı isteği ${s.model.seen.filter(x => x.kind === id).length} kez yolladı`)
  })
  it('üçü de doluysa görev düşmez, bekler', async () => {
    const s = await open(() => true)
    const task = await s.wait(s.send('a.js dosyasını düzelt').id)
    assert.equal(task.status, 'quota', task.error ?? '')
    assert.match(task.note!, /limiti doldu|kotası dolu/)
  })
})
