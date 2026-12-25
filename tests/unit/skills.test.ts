import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { findSkills, parseGithub } from '../../src/main/skills/github.ts'
import { readHeader, Skills } from '../../src/main/skills/skills.ts'
import { tempDir, writeFiles } from '../helpers.ts'

test('skill başlığı düz, tırnaklı ve blok yazımla okunur', () => {
  const read = (body: string) => readHeader(`---\n${body}\n---\nmetin`)
  assert.equal(read('name: a\ndescription: Düz: iki noktalı').description, 'Düz: iki noktalı')
  assert.equal(read('description: "Tırnaklı \\"iç\\" metin"').description, 'Tırnaklı "iç" metin')
  assert.equal(read("description: 'it''s'").description, "it's")
  assert.equal(read('description: >-\n  ilk satır\n  ikinci\nname: b').description, 'ilk satır ikinci')
  assert.equal(read('metadata:\n  description: iç\ndescription: dış').description, 'dış')
  assert.deepEqual(readHeader('# Başlıksız dosya'), {})
})

test('skill listesi: kişisel klasör öndedir, eşitlenenler bulunur, bağlantı projeden dışarı çıkaramaz', () => {
  const dir = tempDir()
  const [home, project] = [path.join(dir, 'ev'), path.join(dir, 'proje')]
  const skill = (text: string, extra = '') => `---\ndescription: ${text}\n${extra}---\nyönerge`
  writeFiles(home, {
    '.claude/skills/ortak/SKILL.md': skill('kişisel'), '.claude/skills/synced/hesap/belge/SKILL.md': skill('eşitlenen'), '.claude/skills/synced/hesap/.staging/x/SKILL.md': skill('yarım'),
    '.codex/skills/elle/SKILL.md': skill('elle', 'disable-model-invocation: true\n'), '.agents/skills/boş/not.md': 'x'
  })
  writeFiles(project, { '.claude/skills/ortak/SKILL.md': skill('projeden'), '.agents/skills/yerel/SKILL.md': skill('yerel') })
  writeFiles(dir, { 'disari/SKILL.md': skill('dışarı') })
  fs.symlinkSync(path.join(dir, 'disari'), path.join(project, '.claude/skills/kacak'), 'junction')
  writeFiles(dir, { 'eklenti-3/skills/belge/SKILL.md': skill('eklentiden'), 'eklenti-3/skills/grup/ic/SKILL.md': skill('iç içe'), 'eklenti-3/hooks/hooks.json': '{}' })
  const list = new Skills(home, path.join(dir, 'skiller')).list(project, [{ name: 'ofis', dir: path.join(dir, 'eklenti-3') }])
  assert.deepEqual(list.map(s => [s.name, s.description, s.source, s.manual]), [
    ['belge', 'eşitlenen', 'claude', false], ['elle', 'elle', 'codex', true], ['ofis:belge', 'eklentiden', 'plugin', false], ['ofis:ic', 'iç içe', 'plugin', false],
    ['ortak', 'kişisel', 'claude', false], ['yerel', 'yerel', 'project', false]
  ])
  assert.equal(new Skills(home, path.join(dir, 'skiller')).text(list[0]!), 'yönerge')
  assert.deepEqual([list[0]!.id, list[2]!.id], [path.join(home, '.claude/skills/synced/hesap/belge'), 'ofis:belge'], 'eklenti klasörü güncellemede değişir, adı değişmez')
})

test('skill kopyasına bağlantı, gizli dosya ve paket klasörü girmez', async () => {
  const dir = tempDir()
  writeFiles(dir, { 'ev/.claude/skills/x/SKILL.md': 'm', 'ev/.claude/skills/x/ref/a.md': 'a', 'ev/.claude/skills/x/.env': 'K=1', 'ev/.claude/skills/x/node_modules/p/i.js': '1', 'gizli/not.md': 'z' })
  fs.symlinkSync(path.join(dir, 'gizli'), path.join(dir, 'ev/.claude/skills/x/bag'), 'junction')
  const skills = new Skills(path.join(dir, 'ev'), path.join(dir, 'skiller'))
  await skills.copy(skills.list(null)[0]!, path.join(dir, 'hedef'))
  assert.deepEqual((fs.readdirSync(path.join(dir, 'hedef'), { recursive: true }) as string[]).map(f => f.replaceAll('\\', '/')).sort(), ['SKILL.md', 'ref', 'ref/a.md'])
})

test('klasörden eklenen skill Trio klasörüne kopyalanır, silinince kaynağı kalır', async () => {
  const dir = tempDir()
  writeFiles(dir, { 'indirilen/bir/SKILL.md': 'm', 'indirilen/bir/.env': 'K=1', 'indirilen/iki/SKILL.md': 'n', 'indirilen/bos/a.md': 'x', 'ev/.claude/skills/arac/SKILL.md': 'z' })
  const skills = new Skills(path.join(dir, 'ev'), path.join(dir, 'skiller'))
  assert.deepEqual(await skills.add(path.join(dir, 'indirilen')), ['bir', 'iki'])
  assert.deepEqual(skills.list(null).map(k => [k.name, k.source]), [['arac', 'claude'], ['bir', 'trio'], ['iki', 'trio']])
  assert.ok(!fs.existsSync(path.join(dir, 'skiller/bir/.env')))
  await assert.rejects(skills.add(path.join(dir, 'indirilen/bir')), /zaten ekli/)
  await assert.rejects(skills.add(path.join(dir, 'indirilen/bos')), /SKILL\.md yok/)
  const [arac, bir] = skills.list(null)
  skills.remove(bir!)
  assert.ok(!fs.existsSync(path.join(dir, 'skiller/bir')) && fs.existsSync(path.join(dir, 'indirilen/bir/SKILL.md')))
  assert.throws(() => skills.remove(arac!), /Kurulduğu araçtan/)
  assert.ok(fs.existsSync(path.join(dir, 'ev/.claude/skills/arac/SKILL.md')))
})

test('GitHub bağlantısı yalnız github.com için okunur', () => {
  assert.deepEqual(parseGithub('https://github.com/a/b.git'), { owner: 'a', repo: 'b', ref: 'HEAD', inside: '' })
  assert.deepEqual(parseGithub('github.com/a/b/tree/main/skills/x/'), { owner: 'a', repo: 'b', ref: 'main', inside: 'skills/x' })
  assert.equal(parseGithub('https://github.com/a/b/blob/main/skills/x/SKILL.md').inside, 'skills/x')
  for (const bad of ['https://github.com.kotu.com/a/b', 'https://kotu.com/github.com/a/b', 'http://github.com/a/b', 'https://github.com/a']) assert.throws(() => parseGithub(bad), /biçiminde/, bad)
})

test('GitHub deposundan yalnız seçilen skill iner; gizli dosya, bağ ve dışarı çıkan yol inmez', async t => {
  const blob = (file: string, mode = '100644') => ({ path: file, mode, type: 'blob', size: 5 })
  let entries = [blob('README.md'), blob('skills/bir/SKILL.md'), blob('skills/bir/ref/a.md'), blob('skills/bir/.env'), blob('skills/bir/bag', '120000'), blob('skills/iki/SKILL.md')]
  const asked: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => { asked.push(url); return url.startsWith('https://api.') ? Response.json({ tree: entries, truncated: false }) : new Response('icerik') })
  const url = 'https://github.com/a/b/tree/main/skills'
  assert.deepEqual(await findSkills(url), [{ path: 'skills/bir', name: 'bir' }, { path: 'skills/iki', name: 'iki' }])
  const dir = tempDir()
  const skills = new Skills(path.join(dir, 'ev'), path.join(dir, 'skiller'))
  await skills.addFromGithub(url, 'skills/bir', 'bir')
  assert.deepEqual((fs.readdirSync(path.join(dir, 'skiller'), { recursive: true }) as string[]).map(f => f.replaceAll('\\', '/')).sort(), ['bir', 'bir/SKILL.md', 'bir/ref', 'bir/ref/a.md'])
  assert.ok(asked.includes('https://raw.githubusercontent.com/a/b/main/skills/bir/ref/a.md'))
  await assert.rejects(skills.addFromGithub(url, 'skills/iki', '../kacak'), /adı olamaz/)
  entries = [blob('skills/iki/SKILL.md'), blob('skills/iki/../../../kacak.md')]
  await assert.rejects(skills.addFromGithub(url, 'skills/iki', 'iki'), /geçersiz dosya yolu/)
  assert.ok(!fs.existsSync(path.join(dir, 'skiller/iki')), 'yarım inen skill kalmaz')
})
