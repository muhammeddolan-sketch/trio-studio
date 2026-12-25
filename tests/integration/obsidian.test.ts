import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Obsidian } from '../../src/main/integrations/obsidian.ts'
import { Permissions } from '../../src/main/permissions/permissions.ts'
import { core, readText, tempDir, writeFiles } from '../helpers.ts'

test('uzun görev sonucu kısaltılır ve otomatik yazma açıkken bile onay bekler', () => {
  const { db, bus, settings, projects, project } = core()
  const vault = tempDir()
  const page = '---\ntip: proje\n---\n> [!summary] Durum\n'
  writeFiles(vault, { 'AGENTS.md': '', 'Bilgi/Kayıt.md': '', 'Projeler/Demo.md': page })
  settings.set('obsidian.vault', vault)
  settings.set('obsidian.enabled', true)
  settings.set('obsidian.autoWrite', true)
  const notes = new Obsidian(db, bus, settings, new Permissions(db, bus, settings))
  const linked = projects.update(project.id, { settings: { obsidianPage: 'Demo' } })
  const result = 'Menü yenilendi. 2 dosya değişti.\n' + 'Ayrıntı. '.repeat(50)
  const pending = notes.queueTaskResult(linked, result)
  assert.equal(pending.status, 'pending')
  assert.ok(pending.content.length <= 240)
  assert.match(pending.content, /^Menü yenilendi\. 2 dosya değişti\. Ayrıntı.*…$/)
  assert.equal(readText(vault, 'Projeler/Demo.md'), page)
  assert.equal(notes.write(linked, pending.id).status, 'written')
  assert.ok(readText(vault, 'Projeler/Demo.md').includes(pending.content))
  assert.throws(() => notes.queue(linked, 'status', result), /240 karakter/)
})

test('tam izinde karar ve görev sonucu sorulmadan yazılır; öbür izinlerde sorulur, salt okunurda engellenir', () => {
  const { db, bus, settings, projects, project } = core()
  const vault = tempDir()
  writeFiles(vault, { 'AGENTS.md': '', 'Bilgi/Kayıt.md': '', 'Projeler/Demo.md': '---\ntip: proje\n---\n> [!summary] Durum\n' })
  settings.set('obsidian.vault', vault)
  settings.set('obsidian.enabled', true)
  assert.equal(settings.get('obsidian.autoWrite'), false)
  const permissions = new Permissions(db, bus, settings)
  const notes = new Obsidian(db, bus, settings, permissions)
  const withAutonomy = (autonomy: 'full' | 'limited' | 'controlled' | 'ask' | 'custom' | 'readonly') => projects.update(project.id, { settings: { obsidianPage: 'Demo', autonomy } })
  const saved = () => readText(vault, 'Projeler/Demo.md')

  for (const autonomy of ['limited', 'controlled', 'ask', 'custom'] as const) {
    const note = notes.queue(withAutonomy(autonomy), 'decision', `Karar ${autonomy}.`)
    assert.equal(note.status, 'pending', autonomy)
    assert.ok(!saved().includes(note.content), autonomy)
  }
  assert.equal(notes.queueTaskResult(withAutonomy('limited'), 'Kısıtlı sonuç.').status, 'pending')

  const readonly = withAutonomy('readonly')
  settings.set('obsidian.autoWrite', true)
  assert.throws(() => notes.queue(readonly, 'decision', 'Engelli karar.'), /engelliyor/)
  assert.throws(() => notes.queueTaskResult(readonly, 'Engelli sonuç.'), /engelliyor/)
  settings.set('obsidian.autoWrite', false)

  const full = withAutonomy('full')
  assert.equal(notes.queue(full, 'decision', 'Renk sabit kalsın.').status, 'written')
  assert.equal(notes.queueTaskResult(full, 'Menü yenilendi.').status, 'written')
  assert.ok(saved().includes('Renk sabit kalsın.') && saved().includes('Menü yenilendi.'))
  assert.ok(!saved().includes('Engelli'))
  assert.deepEqual(permissions.pending({ projectId: project.id }), [])
  settings.set('obsidian.enabled', false)
  assert.throws(() => notes.queue(full, 'decision', 'Kapalı karar.'), /bağlantısı kapalı/)
})

test('sayfa değişince aynı not yeni onayla yalnızca yeni takip sayfasına yazılır', () => {
  const { db, bus, settings, projects, project } = core()
  const vault = tempDir()
  const page = '---\ntip: proje\n---\n'
  writeFiles(vault, {
    'AGENTS.md': '', 'Bilgi/Kayıt.md': '', 'Projeler/İlk.md': page, 'Projeler/İkinci.md': page
  })
  settings.set('obsidian.vault', vault)
  settings.set('obsidian.enabled', true)
  const notes = new Obsidian(db, bus, settings, new Permissions(db, bus, settings))
  const first = projects.update(project.id, { settings: { obsidianPage: 'İlk' } })
  const old = notes.queue(first, 'decision', 'Renk sabit kalsın.', true)
  const second = projects.update(project.id, { settings: { obsidianPage: 'İkinci' } })
  assert.throws(() => notes.write(second, old.id), /takip sayfasına ait değil/)
  const pending = notes.queue(second, 'decision', old.content, true)
  assert.equal(pending.page, 'İkinci')
  assert.equal(pending.status, 'pending')
  assert.notEqual(pending.id, old.id)
  assert.throws(() => notes.write(second, old.id), /Not kaydı bulunamadı/)
  assert.equal(readText(vault, 'Projeler/İkinci.md'), page)
  assert.equal(notes.write(second, pending.id).status, 'written')
  assert.equal(readText(vault, 'Projeler/İlk.md'), page)
  assert.ok(readText(vault, 'Projeler/İkinci.md').includes(old.content))
  assert.throws(() => notes.queue(second, 'decision', old.content), /daha önce yazılmış/)
})
