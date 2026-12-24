import assert from 'node:assert/strict'
import { test } from 'node:test'
import { titleFrom } from '../../src/main/services/conversations.ts'
import { core, tempDir } from '../helpers.ts'

test('sohbet: başlık, taslak, arama, sabitleme, arşiv, silme', () => {
  const t = core()
  const c = t.conversations.create(t.project.id)
  const m = t.conversations.add(c.id, { role: 'user', content: '/fix @Claude Giriş ekranındaki butonu düzelt. Rengi yanlış.' })
  assert.equal(t.conversations.get(c.id).title, 'Giriş ekranındaki butonu düzelt')
  t.conversations.update(c.id, { draft: 'yarım', pinned: true })
  assert.equal(t.conversations.get(c.id).draft, 'yarım')
  for (const q of ['giris', 'GİRİŞ ekran', 'BUTONU', 'yanlis']) assert.equal(t.conversations.search(t.project.id, q)[0]?.messageId, m.id, q)
  assert.equal(t.conversations.search(t.project.id, '"; DROP').length, 0)
  t.conversations.update(c.id, { title: 'Yeni ad', archived: true })
  assert.ok(t.conversations.get(c.id).archivedAt)
  assert.throws(() => t.conversations.update(c.id, { title: '  ' }))
  t.conversations.remove(c.id)
  assert.equal(t.conversations.search(t.project.id, 'giris').length, 0)
  assert.equal(titleFrom('```js\nx\n```'), 'Yeni sohbet')
})

test('sayfalama, dallanma, düzenlemede eski hal arşivlenir, dışa aktarma', () => {
  const t = core()
  const c = t.conversations.create(t.project.id)
  const all = Array.from({ length: 130 }, (_, i) => t.conversations.add(c.id, { role: i % 2 ? 'assistant' : 'user', content: `mesaj ${i}`, agentName: 'Uzman' }))
  const page = t.conversations.messages(c.id)
  assert.equal(page.messages.length, 60)
  assert.equal(page.messages.at(-1)!.content, 'mesaj 129')
  assert.equal(t.conversations.messages(c.id, page.messages[0]!.seq).messages.at(-1)!.content, 'mesaj 69')
  const fork = t.conversations.fork(all[4]!.id)
  assert.equal(t.conversations.messages(fork.id).messages.length, 5)
  t.conversations.rewind(all[4]!.id, 'değişti')
  assert.deepEqual(t.conversations.messages(c.id).messages.map(m => m.content), ['mesaj 0', 'mesaj 1', 'mesaj 2', 'mesaj 3', 'değişti'])
  const kept = t.conversations.list(t.project.id).find(x => x.archivedAt)!
  assert.equal(t.conversations.messages(kept.id, undefined, 500).messages.length, 130)
  assert.match(t.conversations.exportMarkdown(c.id), /## Kullanıcı · .*\n\nmesaj 0/)
})

test('hafıza: ekleme, tekrar önleme, arama, ilgili kayıt, projeler arası yalıtım', () => {
  const t = core()
  const other = t.projects.add(tempDir())
  const add = (content: string, extra = {}) => t.memory.add(t.project.id, { category: 'decision', content, source: 'user', ...extra })
  const a = add('Butonlar limon yeşili olacak')
  assert.equal(add('butonlar  LİMON yeşili olacak').id, a.id)
  add('Veritabanı SQLite', { pinned: true })
  add('Kapalı kayıt buton', { status: 'disabled' })
  t.memory.add(other.id, { category: 'decision', content: 'Gizli proje butonu mor', source: 'user' })
  assert.deepEqual(t.memory.relevant(t.project.id, 'butonun rengini değiştir', 5).map(m => m.content), ['Veritabanı SQLite', 'Butonlar limon yeşili olacak'])
  assert.equal(t.memory.list(t.project.id, 'limon').length, 1)
  t.memory.update(a.id, { content: 'Butonlar turuncu', status: 'outdated' })
  assert.equal(t.memory.list(t.project.id, 'limon').length, 0)
  t.memory.remove(a.id)
  assert.equal(t.memory.list(t.project.id, 'turuncu').length, 0)
  assert.throws(() => add('  '))
})

test('ilgili eski mesajlar yalnız aynı sohbetten gelir', () => {
  const t = core()
  const a = t.conversations.create(t.project.id)
  const b = t.conversations.create(t.project.id)
  t.conversations.add(a.id, { role: 'user', content: 'sepet indirim kuralı yüzde on' })
  t.conversations.add(b.id, { role: 'user', content: 'sepet indirim başka sohbet' })
  const last = t.conversations.add(a.id, { role: 'user', content: 'son' })
  assert.deepEqual(t.conversations.related(a.id, 'sepetteki indirimi düzelt sepet', last.seq, 5).map(m => m.content), ['sepet indirim kuralı yüzde on'])
})
