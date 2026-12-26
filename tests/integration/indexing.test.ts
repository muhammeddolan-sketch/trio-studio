import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { extractImports, extractSymbols } from '../../src/main/indexing/extract.ts'
import { Indexer } from '../../src/main/indexing/indexer.ts'
import { IndexStore, sections } from '../../src/main/indexing/store.ts'
import { applyBlock, parseFileBlocks, parseRequests, parseVerdict } from '../../src/main/orchestrator/protocol.ts'
import { Workspaces } from '../../src/main/orchestrator/workspace.ts'
import { walk } from '../../src/main/projects/walk.ts'
import { core, readText, tempDir, writeFiles } from '../helpers.ts'
import { studio } from '../studio.ts'

const site = {
  'src/pages/LoginPage.tsx': "import { Button } from '../components/Button'\nimport '../styles/login.css'\nexport function LoginPage() { return <Button>Giriş yap</Button> }",
  'src/components/Button.tsx': "import './button.css'\nexport const Button = (p) => <button className=\"btn\" {...p} />",
  'src/components/button.css': '.btn {\n  color: red;\n}\n.btn-primary { color: blue }',
  'src/styles/login.css': '.login-form {\n  padding: 4px;\n}',
  'src/pages/CartPage.tsx': "import { Button } from '../components/Button'\nexport function CartPage() { return <Button>Sepet</Button> }",
  'src/api/orders.ts': 'export async function createOrder() {}', 'src/lib/date.ts': 'export const formatDate = (d) => d',
  'tests/login.test.ts': "import { LoginPage } from '../src/pages/LoginPage'\ntest('login button', () => {})",
  'README.md': '# Mağaza\nGiriş ekranı ve buton hakkında', 'package-lock.json': '{"login":"button"}', 'node_modules/x/login.js': 'button', '.env': 'LOGIN=button',
  'gizli/not.txt': 'button login', '.gitignore': 'gizli/\n*.gen.ts\n', 'src/a.gen.ts': 'login button'
}

test('"Giriş ekranındaki butonu düzelt" sayfa, bileşen ve CSS dosyasını bulur', async () => {
  const dir = tempDir()
  writeFiles(path.join(dir, 'p'), site)
  const store = new IndexStore(path.join(dir, 'd.db'))
  const first = await store.update(path.join(dir, 'p'), { excludes: [], maxFileKb: 512 })
  assert.equal(first.files, 11)
  const files = store.rank('Giriş ekranındaki butonu düzelt.', { limit: 8 }).map(f => f.path)
  for (const f of ['src/pages/LoginPage.tsx', 'src/components/Button.tsx', 'src/components/button.css']) assert.ok(files.slice(0, 5).includes(f), `${f} yok: ${files}`)
  assert.ok(!files.some(f => /env|node_modules|gizli|gen\.ts|lock/.test(f)))
  assert.deepEqual(store.rank('sipariş oluştur', { limit: 3 }).map(f => f.path).slice(0, 1), ['src/api/orders.ts'])
  const pinned = store.rank('butonu düzelt', { limit: 3, pinned: ['README.md'], excluded: ['src/components/Button.tsx'] })
  assert.ok(pinned[0]!.pinned && !pinned.some(f => f.path === 'src/components/Button.tsx'))
  assert.equal(store.rank('Merhaba nasılsın', { limit: 5 }).length, 0)
  assert.equal((await store.update(path.join(dir, 'p'), { excludes: [], maxFileKb: 512 })).changed, 0)
  fs.rmSync(path.join(dir, 'p/src/api/orders.ts'))
  writeFiles(path.join(dir, 'p'), { 'src/api/iade.ts': 'export function refundOrder() {}' })
  assert.equal((await store.update(path.join(dir, 'p'), { excludes: ['*.md'], maxFileKb: 512 })).changed, 3)
  assert.equal(store.symbols('refund')[0]!.path, 'src/api/iade.ts')
  assert.deepEqual(store.search('login css').map(f => f.path), ['src/styles/login.css'])
  assert.match(store.search('login')[0]!.path, /\/login\./)
  store.close()
})

test('seçilen sayfanın stil dosyası istekte hiç geçmese de gelir', async () => {
  const dir = tempDir()
  writeFiles(path.join(dir, 'p'), {
    'index.html': '<title>Kahve Defteri</title>\n<link rel="stylesheet" href="src/stil.css">\n<header><h1>Kahve Defteri</h1></header>\n<script type="module" src="src/uygulama.js"></script>',
    'src/stil.css': 'body { margin: 0 }', 'src/uygulama.js': "// düğme ve seçim burada kurulur, seçim localStorage'da saklanır\nexport const kur = () => {}", 'src/ilgisiz.css': 'td { padding: 0 }'
  })
  const store = new IndexStore(path.join(dir, 'd.db'))
  await store.update(path.join(dir, 'p'), { excludes: [], maxFileKb: 512 })
  const files = store.rank('Header sağına düğme ekle, seçim localStorage içinde saklansın', { limit: 8 }).map(f => f.path)
  assert.ok(files.includes('src/stil.css') && !files.includes('src/ilgisiz.css'), String(files))
  store.close()
})

test('bozuk veya eski dizin yeniden kurulur', async () => {
  const dir = tempDir()
  writeFiles(dir, { 'p/a.ts': 'export function abc() {}', 'd.db': 'bozuk dosya'.repeat(900) })
  const store = new IndexStore(path.join(dir, 'd.db'))
  assert.equal((await store.update(path.join(dir, 'p'), { excludes: [], maxFileKb: 512 })).files, 1)
  store.close()
})

test('simge ve import çıkarımı', () => {
  assert.deepEqual(extractSymbols('a.ts', 'export async function go() {}\nclass Foo {\n  bar(a) {\n    if (x) {\n    }\n  }\n}\nconst fn = (a) => a\ntype T = 1').map(s => [s.name, s.line]), [['go', 1], ['Foo', 2], ['bar', 3], ['fn', 8], ['T', 9]])
  assert.deepEqual(extractSymbols('a.py', 'def run():\nclass A:').map(s => s.name), ['run', 'A'])
  const has = new Set(['src/b.ts', 'src/c/index.tsx', 'src/x.css', 'pkg/m.py'])
  assert.deepEqual(extractImports('src/a.ts', "import b from './b.js'\nimport c from '@/c'\nimport 'react'\nimport './x.css'", p => has.has(p)), ['src/b.ts', 'src/c/index.tsx', 'src/x.css'])
  assert.deepEqual(extractImports('pkg/n.py', 'from .m import x', p => has.has(p)), ['pkg/m.py'])
})

test('büyük dosyanın ilgili bölümü seçilir', () => {
  const text = Array.from({ length: 600 }, (_, i) => (i === 400 ? 'function siparisTutari() {}' : `satir ${i}`)).join('\n')
  const part = sections(text, 'sipariş tutarı yanlış', 2000)
  assert.ok(part.length < 2600 && part.includes('siparisTutari') && part.includes('satırlar atlandı'))
})

test('metin protokolü: blok, düzenleme, satır sonu, belirsiz bölüm, yarım blok', () => {
  const { blocks, text } = parseFileBlocks('Tamam\n@@trio degistir a.js\n@@eski\nx = 1\n@@yeni\nx = 2\n@@eski\ny\n@@yeni\n@@trio son\n@@trio dosya b.md\n```js\nkod\n```\n@@trio son\n@@trio sil c.js')
  assert.deepEqual(blocks.map(b => [b.path, b.action]), [['a.js', 'edit'], ['b.md', 'write'], ['c.js', 'delete']])
  assert.equal(applyBlock(blocks[0]!, 'x = 1\r\ny\r\nz\r\n'), 'x = 2\r\n\r\nz\r\n')
  assert.equal(blocks[1]!.content, 'kod\n')
  assert.ok(!text.includes('@@trio'))
  assert.throws(() => applyBlock(blocks[0]!, 'x = 1\nx = 1\ny'), /birden çok/)
  assert.throws(() => applyBlock(blocks[0]!, 'yok'), /bulunamadı/)
  assert.ok(parseFileBlocks('@@trio dosya a\nyarım').incomplete)
})

test('model istekleri ayrıştırılır, bozuk ve çok satırlı komut alınmaz', () => {
  const { text, requests } = parseRequests('Bitti.\n```trio-istek\n{"komut":"npm i zod","neden":"şema"}\nbozuk\n{"komut":"a\\nb"}\n```\n```trio-hafiza\n{"tur":"mimari","metin":"Tek veritabanı"}\n```')
  assert.equal(text, 'Bitti.')
  assert.deepEqual(requests, { commands: [{ command: 'npm i zod', reason: 'şema' }], memories: [{ category: 'architecture', content: 'Tek veritabanı' }] })
  assert.deepEqual([parseVerdict('x\nTRIO-SONUÇ: DÜZELT').fix, parseVerdict('**TRIO-SONUÇ: ONAY**').fix, parseVerdict('yok').fix], [true, false, false])
})

test('çalışma kopyası: eşitleme, fark, anahtar içeren dosya, dışarıda değişiklik', async () => {
  const t = core({ 'a.txt': 'a\r\nb\r\n', 'b/c.txt': 'c', '.env': 'X', 'key.ts': `const k = "ghp_${'a'.repeat(36)}"`, 'video.mp4': 'v', 'node_modules/m/i.js': '1' })
  const all = new Workspaces(path.join(t.dir, 'calisma'))
  const ws = all.acquire(t.project, 'g1')
  await ws.sync()
  assert.deepEqual(fs.readdirSync(ws.dir).sort(), ['a.txt', 'b'])
  assert.deepEqual(ws.skipped.map(s => s.path).sort(), ['.env', 'key.ts'])
  await ws.write('a.txt', Buffer.from('a\r\nB\r\n'))
  await ws.write('b/c.txt', null)
  await ws.write('yeni.txt', Buffer.from('y'))
  await ws.write('key.ts', Buffer.from('ezildi'))
  await ws.write('.env.local', Buffer.from('s'))
  const snapshot = await ws.edited()
  writeFiles(t.root, { 'a.txt': 'dış' })
  const read = (rel: string) => t.checkpoints.current(t.project.id, rel)
  const { changes, blocked } = await ws.changes(read, () => null)
  assert.deepEqual(changes.map(c => [c.path, !!c.stale]), [['a.txt', true], ['b/c.txt', false], ['key.ts', true], ['yeni.txt', false]])
  assert.deepEqual(blocked, ['.env.local'])
  await ws.write('cop.txt', Buffer.from('yarım'))
  await ws.restore(snapshot.filter(e => e.path === 'yeni.txt'))
  assert.deepEqual((await ws.edited()).map(e => e.path), ['yeni.txt'])
  assert.notEqual(all.acquire(t.project, 'g2').dir, ws.dir)
  all.release('g1')
  assert.equal(all.acquire(t.project, 'g3').dir, ws.dir, 'boşalan kopya yeniden kullanılır')
  assert.equal(readText(t.root, 'b/c.txt'), 'c')
})

test('çalışma kopyası: tazelenince önceki düzenlemenin dayandığı sürüm unutulmaz', async () => {
  const t = core({ 'a.txt': 'ilk', 'b.txt': 'b' })
  const ws = new Workspaces(path.join(t.dir, 'calisma')).acquire(t.project, 'g1')
  await ws.sync()
  await ws.write('a.txt', Buffer.from('asistan'))
  await ws.write('yeni.txt', Buffer.from('asistan'))
  const before = await ws.edited()
  writeFiles(t.root, { 'a.txt': 'kullanıcı', 'yeni.txt': 'kullanıcı', 'b.txt': 'b2' })
  await ws.restore(before)
  const { changes } = await ws.changes(rel => t.checkpoints.current(t.project.id, rel), () => null)
  assert.deepEqual(changes.map(c => [c.path, !!c.stale]), [['a.txt', true], ['yeni.txt', true]])
  assert.equal(String(await ws.read('b.txt')), 'b2', 'dokunulmayan dosya yenilenir')
})

test('yerel Git dışlamaları ve .gitignore önceliği', async () => {
  const dir = tempDir()
  writeFiles(dir, { '.git/info/exclude': '/Surumler/\n*.log', '.gitignore': '!keep.log', 'Surumler/x.ts': '', 'keep.log': '', 'skip.log': '' })
  assert.deepEqual((await walk(dir)).entries.map(e => e.path), ['.gitignore', 'keep.log'])
})

test('dosya sayısı sınırsızdır, işaretli derleme önbelleği gezilmez', async () => {
  const dir = tempDir()
  writeFiles(dir, { 'kod.js': '', 'hedef/CACHEDIR.TAG': 'Signature: 8a477f597d28d172789f06886806bc55', 'hedef/debug/x.js': '', 'tmp/davet/Local State': '{}', 'tmp/davet/Default/000003.log': '', ...Object.fromEntries(Array.from({ length: 20_050 }, (_, i) => [`cok/${i % 50}/${i}.txt`, ''])) })
  const { entries } = await walk(dir)
  assert.equal(entries.length, 20_051)
  assert.ok(!entries.some(e => /^(hedef|tmp)\//.test(e.path)), 'tarayıcı profili de gezilmez')
})

test('PostgreSQL veri klasörü proje dosyası sayılmaz', async () => {
  const dir = tempDir()
  writeFiles(dir, { 'kod.js': '', 'olcum/pg/PG_VERSION': '17', 'olcum/pg/base/1/1259': 'x', 'olcum/pg/pg_wal/000000010000000000000001': 'x', 'olcum/not.md': '' })
  assert.deepEqual((await walk(dir)).entries.map(e => e.path), ['kod.js', 'olcum/not.md'])
})

test('taraması uzun süren projede ardı ardına değişiklik taramayı sürekli çalıştırmaz', async () => {
  const s = await studio({ 'a.ts': '' })
  const worker = path.join(s.dir, 'yavas.mjs')
  fs.writeFileSync(worker, "import { parentPort } from 'node:worker_threads'\nparentPort.on('message', m => setTimeout(() => parentPort.postMessage({ id: m.id, result: { files: 1, indexed: 1, changed: 0 } }), 300))")
  const indexer = new Indexer({ dir: path.join(s.dir, 'yavas'), bus: s.bus, projects: s.projects, settings: s.settings, worker: pathToFileURL(worker) })
  let scans = 0
  s.bus.on(event => { if (event.type === 'index' && event.status.state === 'scanning') scans++ })
  try {
    indexer.watch(s.project.id)
    for (let i = 0; i < 9; i++) {
      await new Promise(r => setTimeout(r, 500))
      writeFiles(s.root, { 'a.ts': String(i) })
    }
    assert.ok(scans <= 3, `${scans} tarama`)
    // Son değişiklik unutulmaz: dinlenme bitince bir kez daha taranır.
    const before = scans
    await new Promise(r => setTimeout(r, 4000))
    assert.ok(scans > before && scans <= before + 2, `sonradan ${scans - before} tarama`)
  } finally { await indexer.close() }
})

test('iç içe .gitignore ve istisna kuralı', async () => {
  const dir = tempDir()
  writeFiles(dir, { '.gitignore': '*.log\n/cikti/\n', 'a.log': '', 'cikti/x.js': '', 'alt/.gitignore': '!onemli.log\nyerel.js', 'alt/onemli.log': '', 'alt/yerel.js': '', 'alt/kod.js': '' })
  assert.deepEqual((await walk(dir)).entries.map(e => e.path), ['.gitignore', 'alt/.gitignore', 'alt/kod.js', 'alt/onemli.log'])
})

test('dosya değişikliğinin hemen ardından kapanış, kapalı veritabanına dokunmaz', async () => {
  const errors: unknown[] = []
  const caught = (error: unknown) => { errors.push(error) }
  process.on('uncaughtException', caught).on('unhandledRejection', caught)
  try {
    const s = await studio({ 'a.ts': 'export const a = 1\n' })
    s.indexer.watch(s.project.id)
    await s.indexer.refresh(s.project.id)
    let seen = false
    s.bus.on(event => { if (event.type === 'index' && event.status.state === 'scanning') seen = true })
    // İzleyici olayı gelsin ama gecikmeli tarama daha başlamasın.
    writeFiles(s.root, { 'b.ts': 'export const b = 1\n' })
    await new Promise(r => setTimeout(r, 40))
    assert.equal(seen, false)
    await s.indexer.close()
    s.db.close()
    await new Promise(r => setTimeout(r, 900))
    assert.deepEqual(errors, [])
    assert.equal(seen, false)
  } finally { process.off('uncaughtException', caught).off('unhandledRejection', caught) }
})

test('açık projenin klasörü değişince yeni klasör taranır ve izlenir', async () => {
  const s = await studio({ 'a.ts': 'export const eski = 1\n' })
  s.indexer.watch(s.project.id)
  await s.indexer.refresh(s.project.id)
  const moved = path.join(s.dir, 'tasinan')
  writeFiles(moved, { 'b.ts': 'export const yeni = 1\n' })
  s.projects.relink(s.project.id, moved)
  s.indexer.watch(s.project.id)
  const found = async (name: string) => {
    for (let i = 0; i < 100; i++) {
      if ((await s.indexer.use(s.project.id, store => store.symbols(name)))?.length) return true
      await new Promise(r => setTimeout(r, 30))
    }
    return false
  }
  assert.equal(await found('yeni'), true)
  writeFiles(moved, { 'c.ts': 'export const sonradan = 1\n' })
  assert.equal(await found('sonradan'), true)
})
