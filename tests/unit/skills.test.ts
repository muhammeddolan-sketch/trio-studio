import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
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
  const list = new Skills(home).list(project)
  assert.deepEqual(list.map(s => [s.name, s.description, s.source, s.manual]), [
    ['belge', 'eşitlenen', 'claude', false], ['elle', 'elle', 'codex', true], ['ortak', 'kişisel', 'claude', false], ['yerel', 'yerel', 'project', false]
  ])
  assert.equal(new Skills(home).text(list[0]!), 'yönerge')
})

test('skill kopyasına bağlantı, gizli dosya ve paket klasörü girmez', async () => {
  const dir = tempDir()
  writeFiles(dir, { 'ev/.claude/skills/x/SKILL.md': 'm', 'ev/.claude/skills/x/ref/a.md': 'a', 'ev/.claude/skills/x/.env': 'K=1', 'ev/.claude/skills/x/node_modules/p/i.js': '1', 'gizli/not.md': 'z' })
  fs.symlinkSync(path.join(dir, 'gizli'), path.join(dir, 'ev/.claude/skills/x/bag'), 'junction')
  const skills = new Skills(path.join(dir, 'ev'))
  await skills.copy(skills.list(null)[0]!, path.join(dir, 'hedef'))
  assert.deepEqual((fs.readdirSync(path.join(dir, 'hedef'), { recursive: true }) as string[]).map(f => f.replaceAll('\\', '/')).sort(), ['SKILL.md', 'ref', 'ref/a.md'])
})
