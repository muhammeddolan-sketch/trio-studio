import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { createBackup, Db, listBackups, openDatabase } from '../../src/main/database/db.ts'
import { Bus } from '../../src/main/services/bus.ts'
import { SettingsService } from '../../src/main/services/settings.ts'
import { core, tempDir } from '../helpers.ts'

test('ilk açılış, yeniden açılış ve iç içe işlem', () => {
  const dir = tempDir()
  const first = openDatabase(dir)
  first.db.insert('settings', { key: 'a', value: '1', updated_at: 1 })
  assert.throws(() => first.db.tx(() => {
    first.db.run("UPDATE settings SET value='2'")
    try { first.db.tx(() => { first.db.run("UPDATE settings SET value='3'"); throw new Error('iç') }) } catch {}
    assert.equal(first.db.get<any>('SELECT value FROM settings').value, '2')
    throw new Error('dış')
  }), /dış/)
  first.db.close()
  const again = openDatabase(dir)
  assert.equal(again.db.get<any>('SELECT value FROM settings').value, '1')
  assert.equal(again.corruptFile, null)
  again.db.close()
})

test('bozuk veritabanı kenara alınır ve son sağlam yedekten döner', async () => {
  const dir = tempDir()
  const { db } = openDatabase(dir)
  db.insert('settings', { key: 'k', value: '"yedekte"', updated_at: 1 })
  await createBackup(db, dir, 3)
  db.close()
  fs.writeFileSync(path.join(dir, 'trio.db'), Buffer.alloc(40_000, 7))
  const result = openDatabase(dir)
  assert.ok(result.corruptFile && fs.existsSync(result.corruptFile))
  assert.ok(Date.now() - result.restoredAt! < 60_000)
  assert.equal(result.db.get<any>('SELECT value FROM settings').value, '"yedekte"')
  result.db.close()
})

test('yedek yoksa bozuk dosya saklanır, boş veritabanıyla açılır', () => {
  const dir = tempDir()
  fs.writeFileSync(path.join(dir, 'trio.db'), 'bozuk'.repeat(5000))
  const result = openDatabase(dir)
  assert.ok(fs.existsSync(result.corruptFile!))
  assert.equal(result.restoredAt, null)
  assert.equal(result.db.all('SELECT * FROM projects').length, 0)
  result.db.close()
})

test('daha yeni sürümün veritabanına dokunulmaz', () => {
  const dir = tempDir()
  const db = new Db(path.join(dir, 'trio.db'))
  db.raw.exec('PRAGMA user_version=999')
  db.close()
  assert.throws(() => openDatabase(dir), /daha yeni/)
})

test('yedek sayısı sınırlı kalır', async () => {
  const dir = tempDir()
  const { db } = openDatabase(dir)
  for (let i = 0; i < 4; i++) { await createBackup(db, dir, 2); await new Promise(r => setTimeout(r, 3)) }
  assert.equal(listBackups(dir).length, 2)
  db.close()
})

test('ayarlar doğrulanır, saklanır, bozuk değer varsayılana döner', () => {
  const t = core()
  t.settings.set('quota.normal', 55)
  assert.throws(() => t.settings.set('quota.normal', 'çok'))
  assert.throws(() => t.settings.set('permissions.command.run', 'allow'))
  t.db.run("INSERT INTO settings VALUES('quota.economy','\"x\"',1)")
  const again = new SettingsService(t.db, new Bus())
  assert.equal(again.get('quota.normal'), 55)
  assert.equal(again.get('quota.economy'), 20)
  again.reset('quota')
  assert.equal(again.get('quota.normal'), 40)
})

test('proje yaşam döngüsü: ekle, arşivle, geri al, taşı, kalıcı sil', () => {
  const t = core({ 'a.txt': 'a' })
  const id = t.project.id
  assert.equal(t.projects.add(t.root).id, id)
  assert.throws(() => t.projects.remove(id), /arşiv/)
  const chat = t.conversations.create(id)
  t.conversations.add(chat.id, { role: 'user', content: 'merhaba dünya' })
  t.projects.archive(id)
  assert.ok(t.projects.get(id).archivedAt)
  t.projects.restore(id)
  const moved = path.join(t.dir, 'tasindi')
  fs.renameSync(t.root, moved)
  assert.equal(t.projects.get(id).missing, true)
  assert.equal(t.projects.relink(id, moved).missing, false)
  t.projects.archive(id)
  t.projects.remove(id)
  assert.equal(t.projects.list().length, 0)
  assert.equal(t.db.get<any>('SELECT count(*) n FROM messages_fts').n, 0)
  assert.ok(fs.existsSync(path.join(moved, 'a.txt')), 'proje dosyaları silinmez')
})

test('v0.2 projeleri taşınır, eksik klasör kaybolmaz', () => {
  const t = core()
  assert.equal(t.projects.importLegacy([t.root, 'D:\\yok\\proje', 'göreli']), 1)
  assert.equal(t.projects.list().find(p => p.name === 'proje' && p.missing)?.path, 'D:\\yok\\proje')
  assert.equal(t.projects.importLegacy(['D:\\yok\\proje']), 0)
})
