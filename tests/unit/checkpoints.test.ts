import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { keepLineEnds, type Change } from '../../src/main/checkpoints/checkpoints.ts'
import { core, readText, writeFiles } from '../helpers.ts'

const b = (s: string | null) => (s === null ? null : Buffer.from(s))
const change = (p: string, before: string | null, after: string | null): Change => ({ path: p, before: b(before), after: b(after) })
const lines = (...x: string[]) => x.join('\r\n') + '\r\n'
const base = lines('1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12')

test('oluştur, düzenle, sil; sonra görevin tamamını geri al', () => {
  const t = core({ 'a.txt': 'eski', 'sil.txt': 'dur' })
  const cp = t.checkpoints.create(t.project.id, { name: 'Görev', kind: 'task' }, [change('a.txt', 'eski', 'yeni'), change('x/y/b.txt', null, 'b'), change('sil.txt', 'dur', null), change('ayni.txt', 'q', 'q')])
  assert.equal(cp.files.length, 3)
  assert.equal(t.checkpoints.apply(cp.id).status, 'applied')
  assert.equal(readText(t.root, 'a.txt'), 'yeni')
  assert.ok(!fs.existsSync(path.join(t.root, 'sil.txt')))
  const { undo, conflicts } = t.checkpoints.revert(cp.id)
  assert.deepEqual(conflicts, [])
  assert.equal(readText(t.root, 'a.txt'), 'eski')
  assert.equal(readText(t.root, 'sil.txt'), 'dur')
  assert.ok(!fs.existsSync(path.join(t.root, 'x')), 'görevin açtığı boş klasör kalmaz')
  assert.equal(t.checkpoints.get(cp.id).status, 'reverted')
  t.checkpoints.revert(undo!.id)
  assert.equal(readText(t.root, 'a.txt'), 'yeni', 'geri alma da geri alınabilir')
})

test('satır sonları karışık dosyada dokunulmayan satır kendi sonunu korur', () => {
  const mixed = 'a\r\nb\nc\r\nd\n'
  assert.equal(keepLineEnds(mixed, 'a\r\nB\r\nc\r\nd\r\n'), 'a\r\nB\r\nc\r\nd\n', 'düzenleyici hepsini CRLF yapmıştı')
  assert.equal(keepLineEnds(mixed, 'a\r\nb\r\nc\r\nyeni\r\nd\r\n'), 'a\r\nb\nc\r\nyeni\r\nd\n')
  assert.equal(keepLineEnds(mixed, 'a\r\nd\r\n'), 'a\r\nd\n')
  assert.equal(keepLineEnds(mixed, 'a\r\nb\r\nc'), 'a\r\nb\nc')
  assert.equal(keepLineEnds('a\r\nb\r\n', 'a\nb\n'), 'a\nb\n', 'tek türdeki dosyada düzenleyicinin seçimi geçerlidir')
})

test('dışarıda değişen dosya ezilmez; ayrı bölge birleşir', () => {
  const t = core({ 'm.txt': base, 'c.txt': 'bir' })
  const cp = t.checkpoints.create(t.project.id, { name: 'G', kind: 'task' }, [change('m.txt', base, base.replace('2\r\n', 'iki\r\n')), change('c.txt', 'bir', 'iki')])
  writeFiles(t.root, { 'm.txt': base.replace('11\r\n', 'onbir\r\n'), 'c.txt': 'kullanıcı' })
  const result = t.checkpoints.apply(cp.id)
  assert.equal(result.status, 'partial')
  assert.equal(readText(t.root, 'm.txt'), base.replace('2\r\n', 'iki\r\n').replace('11\r\n', 'onbir\r\n'))
  assert.equal(readText(t.root, 'c.txt'), 'kullanıcı')
  assert.equal(result.files.find(f => f.path === 'c.txt')!.status, 'conflict')
  t.checkpoints.apply(cp.id, { paths: ['c.txt'], force: true })
  assert.equal(readText(t.root, 'c.txt'), 'iki')
  t.checkpoints.revert(cp.id)
  assert.equal(readText(t.root, 'c.txt'), 'kullanıcı', 'zorla yazmadan önceki hal saklanır')
  assert.equal(readText(t.root, 'm.txt'), base.replace('11\r\n', 'onbir\r\n'))
})

test('geri alma sonraki görevin değişikliğini bozmaz', () => {
  const t = core({ 'm.txt': base })
  const one = base.replace('2\r\n', 'iki\r\n')
  const two = one.replace('11\r\n', 'onbir\r\n')
  const first = t.checkpoints.create(t.project.id, { name: '1', kind: 'task' }, [change('m.txt', base, one)])
  t.checkpoints.apply(first.id)
  t.checkpoints.apply(t.checkpoints.create(t.project.id, { name: '2', kind: 'task' }, [change('m.txt', one, two)]).id)
  t.checkpoints.revert(first.id)
  assert.equal(readText(t.root, 'm.txt'), base.replace('11\r\n', 'onbir\r\n'))
  writeFiles(t.root, { 'm.txt': 'bambaşka' })
  const last = t.checkpoints.list(t.project.id).find(c => c.name === '2')!
  assert.deepEqual(t.checkpoints.revert(last.id).conflicts, ['m.txt'])
  assert.equal(readText(t.root, 'm.txt'), 'bambaşka')
})

test('yazma yarıda hata verirse tamamı eski haline döner', () => {
  const t = core({ 'a.txt': 'a', 'engel': 'dosya' })
  const cp = t.checkpoints.create(t.project.id, { name: 'G', kind: 'task' }, [change('a.txt', 'a', 'A'), change('engel/b.txt', null, 'b')])
  assert.throws(() => t.checkpoints.apply(cp.id), /eski haline döndü/)
  assert.equal(readText(t.root, 'a.txt'), 'a')
  assert.equal(t.checkpoints.get(cp.id).status, 'pending')
})

test('uygulama yazarken kapanırsa açılışta toparlar', () => {
  const t = core({ 'a.txt': 'a', 'b.txt': 'b' })
  const cp = t.checkpoints.create(t.project.id, { name: 'G', kind: 'task' }, [change('a.txt', 'a', 'A'), change('b.txt', 'b', 'B')])
  t.db.run("UPDATE checkpoints SET status='applying' WHERE id=?", cp.id)
  writeFiles(t.root, { 'a.txt': 'A' })
  assert.deepEqual(t.checkpoints.recover(), [cp.id])
  assert.equal(readText(t.root, 'a.txt'), 'a')
  assert.equal(t.checkpoints.apply(cp.id).status, 'applied')
})

test('elle kaydetme, bölüm seçme, reddetme ve temizlik', () => {
  const t = core({ 'm.txt': base })
  const { hash } = t.files.read(t.project.id, 'm.txt')
  t.files.write(t.project.id, 'm.txt', base + 'son', hash)
  assert.throws(() => t.files.write(t.project.id, 'm.txt', 'x', hash), /dışarıda değişti/)
  const now = base + 'son'
  const cp = t.checkpoints.create(t.project.id, { name: 'G', kind: 'task' }, [change('m.txt', now, now.replace('1\r\n', 'BİR\r\n').replace('12\r\n', 'ONİKİ\r\n'))])
  assert.equal(t.checkpoints.diff(cp.files[0]!.id).hunks.length, 2)
  t.checkpoints.keepHunks(cp.files[0]!.id, [1])
  t.checkpoints.apply(cp.id)
  assert.equal(readText(t.root, 'm.txt'), now.replace('12\r\n', 'ONİKİ\r\n'))
  const rejected = t.checkpoints.create(t.project.id, { name: 'R', kind: 'task' }, [change('n.txt', null, 'n')])
  assert.equal(t.checkpoints.reject(rejected.id).status, 'rejected')
  assert.ok(t.checkpoints.usage().bytes > 0)
  t.db.run('UPDATE checkpoints SET created_at=1')
  assert.deepEqual(t.checkpoints.cleanup(30), { bytes: 0, blobs: 0, checkpoints: 0 })
})
