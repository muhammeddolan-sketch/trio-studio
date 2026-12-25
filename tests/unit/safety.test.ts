import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { checkRoot, hasSecretContent, isIgnored, isSecret, normalizeRel, resolveInside } from '../../src/main/projects/safety.ts'
import { core, tempDir, writeFiles } from '../helpers.ts'

test('proje dışına çıkan yollar reddedilir', () => {
  const root = tempDir()
  for (const bad of ['../a', 'a/../../b', '/etc/x', 'C:/Windows/a', 'a\\..\\..\\b', 'con', 'a/nul.txt', 'a:b', 'x.', '', 'a//b']) {
    assert.throws(() => resolveInside(root, bad), Error, bad)
  }
  assert.equal(resolveInside(root, 'src\\a.js'), path.join(root, 'src', 'a.js'))
  assert.equal(normalizeRel('./src/a.js'), 'src/a.js')
})

test('junction ve sabit bağ üzerinden dışarı çıkılamaz', () => {
  const dir = tempDir()
  const root = path.join(dir, 'p')
  const outside = path.join(dir, 'dis')
  writeFiles(dir, { 'p/a.txt': 'a', 'dis/gizli.txt': 'g' })
  fs.symlinkSync(outside, path.join(root, 'kopru'), 'junction')
  fs.linkSync(path.join(outside, 'gizli.txt'), path.join(root, 'sabit.txt'))
  assert.throws(() => resolveInside(root, 'kopru/gizli.txt'), /Bağlantılı/)
  assert.throws(() => resolveInside(root, 'kopru/yeni.txt'), /Bağlantılı/)
  assert.throws(() => resolveInside(root, 'sabit.txt'), /Bağlantılı/)
})

test('gizli ve üretilmiş dosyalar tanınır', () => {
  for (const f of ['.env', '.env.local', 'config/.npmrc', 'id_rsa', 'a/server.pem', 'credentials.json', '.aws/config', 'my-secret.yaml', 'auth.json', 'firebase-service-account.json']) assert.ok(isSecret(f), f)
  for (const f of ['.env.example', 'src/token.ts', 'src/passwordInput.tsx', 'login.css', 'docs/secret-santa.md']) assert.ok(!isSecret(f), f)
  assert.ok(isIgnored('a/node_modules/b.js') && isIgnored('Dist/x.js') && !isIgnored('src/distance.js'))
  assert.ok(hasSecretContent('-----BEGIN RSA PRIVATE KEY-----'))
  assert.ok(!hasSecretContent('const key = process.env.API_KEY'))
})

test('sürücü, kullanıcı ve sistem klasörü proje olamaz', () => {
  for (const p of ['C:\\', process.env.USERPROFILE!, process.env.SystemRoot!]) assert.throws(() => checkRoot(p), Error, p)
})

test('dosya işlemleri: listele, oku, oluştur, adlandır, çöpe taşı', async () => {
  const t = core({ 'src/b.js': 'b', 'src/a10.js': '1', 'src/a2.js': '2', 'node_modules/x/i.js': 'x', '.env': 'A=1', 'logo.png': Buffer.from([1, 0, 2]) })
  assert.deepEqual(t.files.list(t.project.id, '').map(f => [f.name, f.dir, f.secret]), [['src', true, false], ['.env', false, true], ['logo.png', false, false]])
  assert.deepEqual(t.files.list(t.project.id, 'src').map(f => f.name), ['a2.js', 'a10.js', 'b.js'])
  assert.match(t.files.read(t.project.id, 'logo.png').readonly!, /İkili/)
  for (const rel of ['.env', '.env/', './.env', 'alt\\.env', 'alt/.env//']) assert.throws(() => t.files.read(t.project.id, rel), /Gizli/, rel)
  t.files.create(t.project.id, 'src/yeni/c.ts', false)
  assert.throws(() => t.files.create(t.project.id, 'src/b.js', false), /zaten var/)
  t.files.rename(t.project.id, 'src/yeni/c.ts', 'src/d.ts')
  assert.throws(() => t.files.rename(t.project.id, 'src/d.ts', '../d.ts'))
  await t.files.remove(t.project.id, 'src/d.ts')
  assert.deepEqual(t.trashed, [path.join(t.root, 'src', 'd.ts')])
})
