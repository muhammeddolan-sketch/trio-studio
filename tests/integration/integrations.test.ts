import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { Git, parseStatus } from '../../src/main/integrations/git.ts'
import { Obsidian, plainNote, updatePage } from '../../src/main/integrations/obsidian.ts'
import { findServers } from '../../src/main/integrations/preview.ts'
import { isLocalUrl } from '../../src/shared/text.ts'
import { Terminals } from '../../src/main/integrations/terminal.ts'
import { Permissions } from '../../src/main/permissions/permissions.ts'
import { Attachments } from '../../src/main/services/attachments.ts'
import { core, readText, writeFiles } from '../helpers.ts'

const page = '---\ntip: proje\naile: Masaüstü\ndurum: test\nsonraki: eski adım\nguncellendi: 2026-01-01\n---\r\n# Örnek\n> [!summary] 📍 Durum — 1 Oca 2026\n> **Şu an** · eski durum\n> **Sıradaki:** eski adım\n\n[[Masaüstü]]\n\n## Kararlar ve kapılar\nİlk karar.\n\n## Ölçüm\n2026-01-01 ilk ölçüm.\n'

test('proje sayfası: kutu, frontmatter ve bölüm birlikte güncellenir', () => {
  const status = updatePage(page, { kind: 'status', content: 'yeni durum $1' }, '2026-12-24')
  assert.match(status, /> \*\*Şu an\*\* · yeni durum \$1\n/)
  assert.match(status, /guncellendi: 2026-12-24/)
  assert.match(status, /Durum — 24 Ara 2026/)
  const next = updatePage(page, { kind: 'next', content: 'iki "tırnak"' }, '2026-12-24')
  assert.match(next, /sonraki: "iki \\"tırnak\\""/)
  assert.match(next, /> \*\*Sıradaki:\*\* iki "tırnak"/)
  const decision = updatePage(page, { kind: 'decision', content: 'Karar.' }, '2026-12-24')
  assert.match(decision, /İlk karar\.\n\n2026-12-24 Karar\.\n\n## Ölçüm/)
  assert.ok(decision.includes('---\r\n# Örnek'), 'dokunulmayan satır sonları aynı kalır')
  assert.match(updatePage(page.replace(/## Ölçüm[\s\S]*/, ''), { kind: 'measurement', content: 'Hız 3 sn.' }, '2026-12-24'), /## Ölçüm\n2026-12-24 Hız 3 sn\.\n/)
  assert.throws(() => updatePage('# Kavram', { kind: 'decision', content: 'x' }), /proje sayfası değil/)
})

test('kasaya kod, bağ, anahtar ve uzun metin girmez', () => {
  assert.equal(plainNote('- [[Core Web Vitals|CLS]] ve [[Deneme]]\n ölçüldü'), 'CLS ve Deneme ölçüldü')
  assert.throws(() => plainNote('```js\nx\n```'), /kod yazılmaz/)
  assert.throws(() => plainNote(`ghp_${'a'.repeat(36)}`), /anahtar/)
  assert.throws(() => plainNote('a'.repeat(601)), /600/)
})

test('Obsidian eşitleme: onay, tek kayıt, Kayıt.md yalnız eklenir', () => {
  const t = core()
  const vault = path.join(t.dir, 'kasa')
  writeFiles(vault, { 'AGENTS.md': 'kurallar', 'Bilgi/Kayıt.md': '# Kayıt\r\n\r\n## [2026-01-01] karar | İlk\r\nMetin.\r\n', 'Projeler/Masaüstü/proje.md': page, 'Projeler/Masaüstü/Masaüstü.md': '# Masaüstü' })
  const o = new Obsidian(t.db, t.bus, t.settings, new Permissions(t.db, t.bus, t.settings))
  assert.throws(() => o.queue(t.project, 'decision', 'x'), /kapalı/)
  t.settings.set('obsidian.vault', vault)
  t.settings.set('obsidian.enabled', true)
  assert.deepEqual(o.pages().map(p => [p.name, p.next]), [['proje', 'eski adım']])
  assert.equal(o.suggest(t.project), 'proje')
  assert.throws(() => o.queue(t.project, 'decision', 'x'), /takip sayfası/)
  const project = t.projects.update(t.project.id, { settings: { obsidianPage: 'proje' } })
  const record = o.queue(project, 'decision', 'Veritabanı SQLite olacak. Gerekçe: tek dosya.')
  assert.equal(record.status, 'pending')
  assert.equal(readText(vault, 'Projeler/Masaüstü/proje.md'), page, 'onaysız yazılmaz')
  assert.equal(o.write(project, record.id).status, 'written')
  o.write(project, record.id)
  assert.throws(() => o.queue(project, 'decision', 'veritabanı SQLite olacak. gerekçe: tek dosya.'), /daha önce/)
  const log = readText(vault, 'Bilgi/Kayıt.md')
  assert.ok(log.startsWith('# Kayıt\r\n\r\n## [2026-01-01] karar | İlk\r\nMetin.\r\n'))
  assert.match(log, /\r\n\r\n## \[\d{4}-\d\d-\d\d\] karar \| proje Veritabanı SQLite olacak\r\nVeritabanı SQLite olacak\. Gerekçe: tek dosya\.\r\n$/)
  t.settings.set('obsidian.autoWrite', true)
  assert.equal(o.queue(project, 'status', 'Çalışıyor').status, 'written')
  assert.equal(readText(vault, 'Bilgi/Kayıt.md'), log, 'durum güncellemesi Kayıt açmaz')
  assert.deepEqual(fs.readdirSync(path.join(vault, 'Projeler/Masaüstü')).sort(), ['Masaüstü.md', 'proje.md'])
})

test('Git: durum, fark, seçili dosyayla commit, üst depo görünmez', async () => {
  const t = core({ 'a.txt': 'a\n', 'türkçe ad.txt': '1\n' })
  assert.equal((await Git.status(t.root)).repo, false)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@e', ...args], { cwd: t.root, stdio: 'pipe' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'T')
  git('config', 'user.email', 't@e')
  await Git.commit(t.root, ['a.txt'], 'ilk')
  writeFiles(t.root, { 'a.txt': 'b\n', '--force': 'x' })
  const s = await Git.status(t.root)
  assert.equal(s.branch, 'main')
  assert.deepEqual(s.files.map(f => [f.path, f.code]).sort(), [['--force', 'untracked'], ['a.txt', 'modified'], ['türkçe ad.txt', 'untracked']])
  assert.deepEqual((await Git.diff(t.root, 'a.txt')).hunks.map(h => h.lines), [['-a', '+b']])
  assert.deepEqual((await Git.diff(t.root, '--force')).hunks[0]!.lines, ['+x', '\\ No newline at end of file'])
  await Git.commit(t.root, ['--force', 'türkçe ad.txt'], 'ikinci\n\ngövde')
  assert.deepEqual((await Git.log(t.root)).map(c => c.subject), ['ikinci', 'ilk'])
  assert.deepEqual((await Git.status(t.root)).files.map(f => f.path), ['a.txt'])
  await assert.rejects(Git.commit(t.root, ['../x'], 'm'))
  fs.mkdirSync(path.join(t.root, 'alt'))
  assert.equal((await Git.status(path.join(t.root, 'alt'))).repo, false)
  assert.equal(parseStatus('u UU N... 1 2 3 4 a b c d.txt\0').files[0]!.code, 'conflict')
})

test('Git: silinen, adı değişen ve gizli dosya; çakışma; yeni dalın gönderilmesi', async () => {
  const t = core({ 'a.txt': 'a\nb\nc\nd\n', 'sil.txt': '1\n', 'sil2.txt': '2\n' })
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' })
  const identity = (dir: string) => { git(dir, 'config', 'user.name', 'T'); git(dir, 'config', 'user.email', 't@e') }
  git(t.root, 'init', '-q', '-b', 'main')
  identity(t.root)
  await Git.commit(t.root, ['a.txt', 'sil.txt', 'sil2.txt'], 'ilk')
  assert.equal((await Git.status(t.root)).target, null)
  await assert.rejects(Git.push(t.root), /Uzak depo/)

  fs.mkdirSync(path.join(t.root, 'yeni'))
  git(t.root, 'mv', 'a.txt', 'yeni/b.txt')
  git(t.root, 'rm', '-q', 'sil.txt')
  fs.rmSync(path.join(t.root, 'sil2.txt'))
  writeFiles(t.root, { '.env': 'GIZLI=1\n', 'yeni/b.txt': 'a\nb\nc\nd\ne\n' })
  fs.mkdirSync(path.join(t.root, 'ic'))
  git(path.join(t.root, 'ic'), 'init', '-q')
  writeFiles(t.root, { 'ic/x.txt': 'x' })
  const { files } = await Git.status(t.root)
  assert.deepEqual(files.map(f => [f.path, f.code, f.from, f.secret]).sort(), [['.env', 'untracked', undefined, true], ['sil.txt', 'deleted', undefined, false], ['sil2.txt', 'deleted', undefined, false], ['yeni/b.txt', 'renamed', 'a.txt', false]])
  await assert.rejects(Git.diff(t.root, '.env'), /Gizli/)
  assert.deepEqual((await Git.diff(t.root, 'yeni/b.txt')).hunks.flatMap(h => h.lines.filter(l => l[0] !== ' ')), ['+e'])
  await Git.commit(t.root, ['sil.txt', 'sil2.txt', 'yeni/b.txt'], 'taşındı')
  assert.deepEqual((await Git.status(t.root)).files.map(f => f.path), ['.env'])
  assert.equal(git(t.root, 'ls-tree', '-r', '--name-only', 'HEAD').trim(), 'yeni/b.txt')

  const remote = path.join(t.dir, 'uzak.git')
  const other = path.join(t.dir, 'baska')
  git(t.dir, 'init', '-q', '--bare', '-b', 'main', remote)
  git(t.root, 'remote', 'add', 'origin', remote)
  assert.deepEqual([(await Git.status(t.root)).upstream, (await Git.status(t.root)).target], [null, 'origin/main'])
  await Git.push(t.root)
  assert.deepEqual([(await Git.status(t.root)).upstream, (await Git.status(t.root)).ahead], ['origin/main', 0])
  git(t.dir, 'clone', '-q', remote, other)
  identity(other)
  writeFiles(other, { 'yeni/b.txt': 'a\nb\nöteki\nd\ne\n', 'baska.txt': '1\n' })
  await Git.commit(other, ['yeni/b.txt', 'baska.txt'], 'öteki')
  await Git.push(other)

  writeFiles(t.root, { 'yeni/b.txt': 'a\nb\nbenim\nd\ne\n' })
  await Git.commit(t.root, ['yeni/b.txt'], 'benim')
  await assert.rejects(Git.push(t.root), /git pull/)
  assert.throws(() => git(t.root, 'pull', '-q', '--no-rebase'))
  const merging = await Git.status(t.root)
  assert.deepEqual([merging.merging, merging.files.find(f => f.path === 'yeni/b.txt')?.code], [true, 'conflict'])
  await assert.rejects(Git.commit(t.root, ['baska.txt'], 'm'), /Çakışan/)
  await assert.rejects(Git.resolve(t.root, 'yeni/b.txt'), /işaretleri/)
  writeFiles(t.root, { 'yeni/b.txt': 'a\nb\nikisi\nd\ne\n' })
  await Git.resolve(t.root, 'yeni/b.txt')
  await Git.commit(t.root, ['yeni/b.txt'], 'birleşti')
  const done = await Git.status(t.root)
  assert.deepEqual([done.merging, done.ahead, done.behind, done.files.map(f => f.path)], [false, 2, 0, ['.env']])
  await Git.push(t.root)
  assert.equal(git(remote, 'log', '-1', '--format=%s').trim(), 'birleşti')
})

test('Git: ad kalıp sayılmaz; gizli dosya klasör, kalıp veya eski ad üzerinden de okunmaz', async () => {
  const t = core({ 'app/[id].txt': '1\n', 'app/i.txt': '1\n', '.env': 'A=1\nB=2\nC=3\nD=4\n', 'klasor/.env': 'GIZLI=1\n', 'sil.txt': '1\n' })
  const git = (...args: string[]) => execFileSync('git', args, { cwd: t.root, stdio: 'pipe', encoding: 'utf8' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'T')
  git('config', 'user.email', 't@e')
  await Git.commit(t.root, ['.env', 'klasor/.env', 'sil.txt'], 'ilk')
  await Git.commit(t.root, ['app/[id].txt'], 'köşeli')
  assert.deepEqual((await Git.status(t.root)).files.map(f => f.path), ['app/i.txt'])
  git('mv', '.env', 'ayar.txt')
  git('rm', '-q', 'sil.txt')
  writeFiles(t.root, { 'ayar.txt': 'A=1\nB=2\nC=3\nD=5\n', 'klasor/.env': 'GIZLI=2\n' })
  assert.equal((await Git.status(t.root)).files.find(f => f.path === 'ayar.txt')?.from, '.env')
  for (const rel of ['ayar.txt', 'klasor', '.en[v]', 'klasor/.en?', 'klasor/.env']) await assert.rejects(Git.diff(t.root, rel), rel)
  assert.deepEqual((await Git.diff(t.root, 'sil.txt')).hunks.map(h => h.lines), [['-1']], 'silinmesi hazırlanmış dosyanın farkı')
})

test('Git: komut satırına sığmayan sayıda dosya tek commit\'e girer; kancalar kullanıcının ortamıyla çalışır', async () => {
  const many = Array.from({ length: 260 }, (_, i) => `cok/${'uzun-'.repeat(25)}${String(i).padStart(3, '0')}.txt`)
  assert.ok(many.join(' ').length > 32_767)
  const t = core(Object.fromEntries(many.map(p => [p, p])))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: t.root, stdio: 'pipe', encoding: 'utf8' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'T')
  git('config', 'user.email', 't@e')
  writeFiles(t.root, { '.git/hooks/pre-commit': '#!/bin/sh\ngit diff --cached --name-only -- "*.txt" | wc -l > .git/kanca.txt\n' })
  await Git.commit(t.root, many, 'hepsi')
  assert.equal(git('ls-files').trim().split('\n').length, 260)
  assert.equal(readText(t.root, '.git/kanca.txt').trim(), '260')
})

test('terminal gerçek kabukta proje klasöründe açılır', async () => {
  const t = core()
  const terminals = new Terminals(t.bus)
  const { id } = await terminals.create(t.project.id, t.root, 'cmd.exe', 80, 24)
  terminals.write(id, 'set /a 4000+271\r')
  for (let i = 0; i < 300 && !terminals.history(id).includes('4271'); i++) await new Promise(r => setTimeout(r, 20))
  assert.ok(terminals.history(id).includes('4271') && terminals.history(id).includes(path.basename(t.root)))
  terminals.close(id)
  assert.deepEqual(terminals.list(t.project.id), [])
  await new Promise(r => setTimeout(r, 300))
})

test('yerel sunucu bulunur, dış adres kabul edilmez', async () => {
  const server = http.createServer((_, res) => res.setHeader('content-type', 'text/html').end('<title>Deneme</title>')).listen(0)
  const { port } = server.address() as { port: number }
  assert.deepEqual((await findServers([`ready on http://localhost:${port}/`])).filter(s => s.url.endsWith(String(port))), [{ url: `http://localhost:${port}`, title: 'Deneme' }])
  server.close()
  assert.deepEqual(['http://localhost:3000/a', 'http://127.0.0.1:80', 'http://localhost.kotu.com', 'file:///c:/x', 'http://a@localhost', 'https://example.com'].map(isLocalUrl), [true, true, false, false, false, false])
})

test('ekler: tür içerikten anlaşılır, gizli ve ikili dosya alınmaz', () => {
  const t = core()
  const a = new Attachments(path.join(t.dir, 'ekler'))
  const png = Buffer.from('89504e470d0a1a0a0000', 'hex')
  assert.deepEqual([a.add('ekran.bmp', png).name, a.add('C:\\x\\not.md', Buffer.from('ş')).name], ['ekran.png', 'not.md'])
  for (const [name, data] of [['.env', 'a'], ['x.exe', Buffer.from([0xff, 0xfe, 0])], ['k.txt', '-----BEGIN PRIVATE KEY-----']] as const) assert.throws(() => a.add(name, Buffer.from(data as string)))
  assert.throws(() => a.path({ id: '../x', name: 'a.png', kind: 'image' }))
  a.cleanup(new Set(), -1000)
  assert.equal(fs.readdirSync(path.join(t.dir, 'ekler')).length, 0)
})
