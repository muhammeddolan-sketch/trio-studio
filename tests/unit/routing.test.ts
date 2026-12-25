import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Agents } from '../../src/main/agents/agents.ts'
import { suggestTeam } from '../../src/main/agents/suggest.ts'
import { retiredTeams } from '../../src/main/agents/defaults.ts'
import { withEffort } from '../../src/shared/models.ts'
import { choose, remaining } from '../../src/main/orchestrator/policy.ts'
import { parseInput, routeMessage } from '../../src/main/orchestrator/router.ts'
import { classifyCommand, Permissions } from '../../src/main/permissions/permissions.ts'
import type { ProviderId, QuotaState, StepKind } from '../../src/shared/types/domain.ts'
import { core } from '../helpers.ts'

const t = core()
const agents = new Agents(t.db, t.bus)
const options = { agents: agents.list(), teams: agents.teams() }
const key = (id: string) => agents.get(id).builtinKey
const run = (text: string, extra = {}) => {
  const { route } = routeMessage(text, { ...options, ...extra })
  return [route.intent, route.write, route.steps.map(s => key(s.agentId)).join('+')].join(' ')
}

test('devam isteği son geliştirme uzmanını izler', () => {
  const lastDeveloper = () => options.agents.find(a => a.builtinKey === 'frontend')!.id
  for (const text of ['devam et', 'tamam devam et', 'onaylıyorum devam et', 'tamam bunları yapmaya başla sırayla', 'hepsini sırayla yap', 'başla']) {
    assert.equal(run(text, { lastDeveloper }), 'code true frontend')
    assert.equal(run(text, { lastDeveloper: () => undefined }), run(text))
  }
  assert.equal(run('devam et', { lastDeveloper: () => 'silindi' }), run('devam et'))
  assert.equal(run('@backend devam et', { lastDeveloper }), run('@backend devam et'))
})

test('istek doğru uzmana gider, basit iş ekip çalıştırmaz', () => {
  const cases: Record<string, string> = {
    'Merhaba': 'chat false chat',
    'nasılsın?': 'chat false chat',
    'Bu butonun rengini değiştir.': 'code true frontend',
    'Giriş ekranındaki butonu düzelt.': 'code true frontend',
    'tamam bunları yapmaya başla sırayla': 'code true backend',
    'hadi başla': 'code true backend',
    'sen başlat bunları': 'code true backend',
    'sen başlat ama bunları kendi terminalinde başlat': 'code true backend',
    'Testleri çalıştır.': 'code true backend',
    'Uygulamayı nasıl başlatırım?': 'research false architect',
    'Sunucuyu kapattım': 'chat false chat',
    'Testleri düzeltmeye başla': 'code true backend',
    'tamam bu sorunlarıda çöz sonra canlıya alalım yeni sürümü': 'code true backend',
    'Giriş ekranındaki sorunu çözün': 'code true frontend',
    'Hataları incele ve çöz': 'code true backend',
    'Bu sorunu nasıl çözerim?': 'research false architect',
    'Ekran çözünürlüğü kaç?': 'research false architect',
    'Bu planı uygula': 'code true backend',
    'Planla ve yapmaya başla': 'code true backend',
    'Planlamaya başla': 'plan false manager',
    '/goal API hatasını düzelt': 'code true backend',
    'Oyun ne zaman başladı?': 'chat false chat',
    'Butonu düzeltir misin?': 'code true frontend',
    'performans sorunlarını incele': 'review false performance',
    'API uç noktasına sayfalama ekle': 'code true backend',
    'Kullanıcı tablosuna migration yaz': 'code true backend',
    'Bu proje ne yapıyor?': 'research false architect',
    'login fonksiyonu nerede çağrılıyor?': 'research false architect',
    'Bu hatayı nasıl düzeltirim?': 'research false architect',
    'src/app.ts dosyasını incele': 'review false review',
    'güvenlik açığı var mı incele': 'review false security',
    'README dosyasını güncelle': 'doc true docs',
    'sepet için birim testi yaz': 'test true test',
    'ödeme akışı için plan hazırla': 'plan false manager',
    'ayarlar ekranını yeniden tasarla': 'design false design',
    'Dosyaları değiştirme, sadece incele: menü neden kayıyor': 'review false review',
    'Dosyaları değiştirme, butonun düzeltilmiş halini yaz': 'research false architect',
    'Butonu düzeltirken hiçbir dosyaya dokunma': 'research false architect',
    'Düğmenin yazısını "Kaydet" yap. Başka bir şeyi değiştirme.': 'code true frontend',
    'Butonu düzelt, diğer dosyalara dokunma': 'code true frontend',
    'Menüye dokunma, butonun rengini düzelt': 'code true frontend',
    'Şifre değiştirme ekranını düzelt': 'code true frontend',
    'Menüye dokunma': 'research false architect',
    'Başlığı büyüt, gerisine dokunma': 'code true frontend',
    // Soru sözcüğü başka cümledeyse iş yine yapılır.
    'Bir görev listesi uygulaması yap. test/depo.test.js için 12 test yaz. README.md dosyasına nasıl açılacağını yaz.': 'code true backend',
    'Giriş neden çalışmıyor? Düzelt.': 'code true backend',
    'Sepet toplamını düzelt. Birim testi de ekle.': 'code true backend',
    'Sepet sayfasına kupon alanı ekle. Mimariyi bozma, sonra kontrol et.': 'code true frontend',
    'README dosyasına nasıl kurulacağını ekle': 'doc true docs',
    'How does login work? Fix the button.': 'code true backend',
    'Bu kod nasıl çalışıyor? Bir şey ekleme.': 'research false architect',
    'Sipariş ekleme sayfası var. Kaydedince neden hata veriyor?': 'research false architect',
    'Ekle düğmesi mavi. Neden kırmızı değil?': 'research false architect'
  }
  for (const [text, expected] of Object.entries(cases)) assert.equal(run(text), expected, text)
})

test('yalnız selamlaşma dosyasız gider; tanınmayan istek de projeyi okuyabilir', () => {
  const project = (text: string) => { const { route } = routeMessage(text, options); return [route.project, route.write] }
  for (const text of ['selam', 'Merhaba!', 'nasılsın?', 'Selam, nasıl gidiyor?', 'teşekkürler', 'tamam', '/summary']) assert.deepEqual(project(text), [false, false], text)
  for (const text of ['kasayı tara oradan bak', 'sen bu kasanın içine bakamıyor musun', 'en son ne iş yaptık', 'kaldığımız yerden devam et', 'login bozuk', 'neler var burada', 'selam, notlarıma bak']) assert.deepEqual(project(text), [true, false], text)
  assert.deepEqual(project(`selam${' '.repeat(5000)}x`), [true, false], 'uzun boşluk kilitlemez')
  for (const text of ['hataları bul', 'bug bul', 'hata var mı bul']) assert.equal(run(text), 'review false review', text)
})

test('adı geçen hesap bağlantısı tek adımlı işi Claude\'a verir, seçilen asistana dokunmaz', () => {
  const connectors = ['Gmail', 'Google Calendar', 'Google Drive', 'Google Cloud BigQuery', 'Slack', 'Canva', 'OpenSEO', 'Claude Docs']
  const steps = (text: string, extra = {}) => routeMessage(text, { ...options, connectors, ...extra }).route.steps.map(s => [s.provider ?? null, s.note?.split(' yalnız')[0]])
  const cases: Record<string, string | undefined> = {
    'Slack\'e deploy bitti yaz': 'Slack', 'slacke deploy bitti yaz': 'Slack', 'takvimime yarına toplantı ekle': 'Google Calendar', 'maillerimi oku, README\'ye ekle': 'Gmail',
    'Gmail\'deki faturayı bul': 'Gmail', 'Drive\'daki sözleşmeyi README\'ye ekle': 'Google Drive', 'BigQuery\'deki tabloyu ekle': 'Google Cloud BigQuery', 'OpenSEO ile anahtar kelime bul': 'OpenSEO',
    'canvas çizimini düzelt': undefined, 'sürücü (driver) kodunu düzelt': undefined, 'Butonu düzelt': undefined, 'claude.ts dosyasını düzelt': undefined
  }
  for (const [text, name] of Object.entries(cases)) assert.deepEqual(steps(text), [[name ? 'claude' : null, name]], text)
  assert.deepEqual(steps('@codex Slack\'e yaz'), [['codex', undefined]])
  assert.deepEqual(steps('Slack\'e yaz', { connectors: [] }), [[null, undefined]])
  assert.ok(steps('@ekip Slack butonunu ekle').length > 1 && steps('@ekip Slack butonunu ekle').every(([p]) => !p))
})

test('büyük işe yetecek en küçük ekip kurulur, aşamalar sıralıdır', () => {
  const { route } = routeMessage('Yeni bir uygulamayı baştan sona geliştir.', options)
  assert.equal(route.complexity, 'complex')
  assert.deepEqual(route.steps.map(s => [s.stage, s.kind]), [[1, 'plan'], [2, 'code'], [3, 'code'], [4, 'review']])
  assert.deepEqual(routeMessage('@Codex yeni bir uygulamayı baştan sona geliştir.', options).route.steps.map(s => [s.kind, s.provider]), [['code', 'codex']], 'seçilen asistan ekiple değişmez')
})

test('skill seçimi: yalnız bilinen ad tanınır, yerleşik komut öndedir', () => {
  const list = agents.list()
  const skill = parseInput('/arayuz-kur @Codex butonu düzelt', list, ['arayuz-kur', 'plan'])
  assert.deepEqual([skill.skill, skill.command, skill.text, skill.providers], ['arayuz-kur', null, 'butonu düzelt', ['codex']])
  assert.deepEqual([parseInput('/plan x', list, ['plan']).command, parseInput('/plan x', list, ['plan']).skill], ['plan', null])
  assert.deepEqual([parseInput('/bilinmeyen x', list, ['a']).skill, parseInput('/bilinmeyen x', list, ['a']).text], [null, '/bilinmeyen x'])
  assert.match(parseInput('/arayuz-kur', list, ['arayuz-kur']).text, /^arayuz-kur skill'ini bu projede uygula/)
})

test('anma ve eğik çizgi komutları', () => {
  const p = parseInput('/fix @Codex @frontend şu @bilinmeyen butonu düzelt', agents.list())
  assert.equal(p.command, 'fix')
  assert.deepEqual(p.providers, ['codex'])
  assert.deepEqual(p.agents.map(a => a.slug), ['frontend'])
  assert.equal(p.text, 'şu @bilinmeyen butonu düzelt')
  assert.equal(parseInput('/fixer x', []).command, null)
  assert.equal(parseInput('mail@claude.com', []).providers.length, 0)
  assert.equal(run('@ekip butonu düzelt'), 'code true frontend+review')
  const two = routeMessage('@Claude @Codex butonu düzelt', options).route
  assert.deepEqual(two.steps.map(s => [s.kind, s.provider, s.stage]), [['code', 'claude', 1], ['review', 'codex', 2]])
  assert.equal(run('/review menü'), 'review false review')
  const member = (key: string, kind: 'code' | 'test') => ({ agentId: agents.list().find(x => x.builtinKey === key)!.id, kind, stage: 1, enabled: true })
  const mine = { id: 'm', name: 'Benim', description: '', builtinKey: null, sort: 0, members: [member('backend', 'code'), member('test', 'test')] }
  assert.equal(run('api hatasını düzelt', { teams: [mine], teamId: 'm' }), 'code true backend+test')
  assert.equal(run('@ekip api hatasını düzelt', { teams: [mine] }), 'code true backend+test', 'kendi ekibi önce gelir')
  assert.equal(run('@ekip ödeme akışı için plan hazırla', { teams: [mine] }), 'plan false manager+architect', 'işi yapamayan ekip çağrılmaz')
})

test('uzman ve ekip yaşam döngüsü', () => {
  const a = agents.duplicate(agents.list().find(x => x.builtinKey === 'design')!.id)
  assert.equal(a.slug, 'ui-ux-tasarimcisi-kopya')
  agents.update(a.id, { name: 'Marka', enabled: false, projectIds: ['x'] })
  assert.ok(!agents.available(t.project.id).some(x => x.id === a.id))
  const team = agents.saveTeam(null, { name: 'Benim', description: '', members: [{ agentId: a.id, kind: 'design', stage: 2, enabled: true }] })
  assert.throws(() => agents.saveTeam(team.id, { ...team, members: [] }))
  agents.remove(a.id)
  assert.equal(agents.team(team.id).members.length, 0)
  const chat = agents.list().find(x => x.builtinKey === 'chat')!
  assert.throws(() => agents.remove(chat.id))
  agents.update(chat.id, { name: 'Değişti' })
  agents.reset()
  assert.equal(agents.get(chat.id).name, 'Sohbet Asistanı')
  assert.ok(agents.teams().some(x => x.name === 'Benim'))
  assert.equal(agents.teams().length, 1)
})

const now = Date.now()
const quota = (provider: ProviderId, left: number, group = provider === 'antigravity' ? 'Gemini' : '', resetAt: number | null = now + 1e6): QuotaState =>
  ({ provider, status: 'ready', updatedAt: now, error: null, rows: [{ group, label: '5 saat', window: '5h', left, resetAt }, { group, label: 'Haftalık', window: 'week', left: 100, resetAt }] })
const developer = { ...agents.list().find(a => a.builtinKey === 'backend')!, provider: 'codex' as const, fallbackProvider: 'claude' as const }
const models = {
  claude: ['fable', 'opus', 'sonnet', 'haiku'], codex: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-sol', 'gpt-6-luna'],
  antigravity: ['neon-high', 'neon-medium', 'neon-low', 'carbon-medium', 'carbon-high', 'hydrogen-high', 'hydrogen-xhigh', 'hydrogen-low'].map(n => `gemini-4-${n}`)
} as unknown as Record<ProviderId, { id: string; name: string }[]>
for (const id of ['claude', 'codex', 'antigravity'] as const) models[id] = (models[id] as unknown as string[]).map(m => ({ id: m, name: m }))
const pick = (codex: number, claude: number, extra = {}) => {
  const c = choose({ agent: developer, weight: 'medium', models: id => models[id], quotas: [quota('codex', codex), quota('claude', claude), quota('antigravity', 90)], settings: t.settings.all(), usable: () => true, ...extra })
  return `${c.action} ${c.provider} ${c.model} ${c.effort}`
}

test('kota eşikleri: normal, ekonomik, alternatif, koruma, bitti', () => {
  const [sol, son] = ['gpt-6.2-sol', 'sonnet']
  assert.equal(pick(80, 80), `run codex ${sol} medium`)
  assert.equal(pick(35, 80), `run codex ${sol} low`)
  assert.equal(pick(35, 80, { effort: 'high' }), `run codex ${sol} high`, 'seçilen efor kota için düşürülmez')
  assert.equal(pick(35, 80, { weight: 'heavy' }), 'run codex null high')
  assert.equal(pick(15, 80), `run claude ${son} medium`)
  assert.equal(pick(15, 12), 'run antigravity gemini-4-neon-medium medium')
  assert.equal(pick(5, 15), `run claude ${son} low`)
  assert.equal(pick(5, 80, { forced: 'codex' }), `run codex ${sol} low`)
  assert.equal(pick(0, 80, { forced: 'codex' }), `run claude ${son} medium`)
  assert.equal(pick(0, 0, { usable: (p: ProviderId) => p !== 'antigravity' }), `wait codex ${sol} low`)
  assert.equal(pick(80, 80, { usable: () => false }), `none codex ${sol} medium`)
  assert.equal(pick(80, 0, { exclude: new Set(['codex']), needsImages: true }), `none codex ${sol} medium`)
  assert.equal(pick(5, 80, { agent: { ...developer, priority: 'high' } }), `run codex ${sol} low`)
  const off = { ...t.settings.all(), 'quota.switching': false }
  assert.equal(choose({ agent: developer, weight: 'medium', models: () => [], quotas: [quota('codex', 0), quota('claude', 90)], settings: off, usable: () => true }).action, 'wait')
})

test('ana asistan kapalıyken tek yedeğin kota yenilenme saati korunur', () => {
  const resetAt = now + 60_000
  const select = (left: number, failed: boolean) => choose({
    agent: agents.list().find(a => a.builtinKey === 'chat')!, kind: 'chat', coordinator: true,
    forced: 'claude', weight: 'light', models: id => models[id], settings: t.settings.all(),
    usable: id => id === 'codex', exclude: failed ? new Set<ProviderId>(['codex']) : undefined,
    quotas: [quota('codex', left, '', resetAt)], now
  })
  const waiting = select(0, true)
  assert.deepEqual([waiting.action, waiting.provider, waiting.resetAt], ['wait', 'codex', resetAt])
  assert.equal(select(0, false).action, 'wait')
  assert.equal(select(2, true).action, 'none', 'gösterge sıfır değilse erken yeniden denenmez')
  const ready = select(100, false)
  assert.deepEqual([ready.action, ready.provider, ready.effort], ['run', 'codex', 'medium'])
})

test('asistanı seçilmemiş uzman işe ve kalan kotaya göre dağılır', () => {
  const who = (kind: StepKind, codex: number, claude: number, antigravity: number, extra = {}) => choose({
    agent: agents.list().find(a => a.builtinKey === 'backend')!, kind, weight: 'medium', models: id => models[id],
    quotas: [quota('codex', codex), quota('claude', claude), quota('antigravity', antigravity)], settings: t.settings.all(), usable: () => true, ...extra
  }).provider
  assert.deepEqual((['chat', 'plan', 'code', 'design', 'doc'] as const).map(k => who(k, 80, 80, 80)), ['claude', 'claude', 'codex', 'antigravity', 'antigravity'])
  assert.equal(who('review', 59, 28, 96, { authors: ['codex'] }), 'antigravity', 'kotası dolu duran asistan işe girer')
  assert.equal(who('code', 59, 28, 96), 'codex', 'dosya aracı olan önde')
  assert.equal(who('code', 40, 28, 96), 'antigravity')
  assert.equal(who('code', 40, 28, 96, { weight: 'heavy' }), 'codex', 'ağır kod projeyi gezebilene gider')
  assert.equal(who('code', 60, 85, 50, { current: 'codex' }), 'codex', 'yarım iş el değiştirmez')
  assert.equal(who('code', 60, 85, 50), 'claude')
  assert.equal(who('plan', 80, 80, 80, { peers: ['claude'] }), 'codex', 'aynı aşamadaki iki görüş farklı asistandan')
  assert.equal(who('design', 80, 70, 100, { needsImages: true }), 'codex')
  assert.equal(who('code', 0, 50, 100, { usable: (p: ProviderId) => p === 'claude' }), 'claude')
  assert.equal(who('code', 80, 80, 80, { forced: 'antigravity' }), 'antigravity')
})

test('işin ağırlığı modeli ve eforu belirler', () => {
  const weights = (text: string) => routeMessage(text, options).route.steps.map(s => s.weight).join()
  const cases: Record<string, string> = {
    'Merhaba': 'light', 'README dosyasını güncelle': 'light', '/summary': 'light', 'Bu butonun rengini değiştir.': 'medium', 'src/app.ts dosyasını incele': 'medium',
    'ödeme akışı için plan hazırla': 'heavy', 'güvenlik açığı var mı incele': 'heavy', 'API yetki kontrolündeki güvenlik açığını düzelt': 'heavy',
    'Yeni bir uygulamayı baştan sona geliştir.': 'heavy,heavy,heavy,heavy'
  }
  for (const [text, expected] of Object.entries(cases)) assert.equal(weights(text), expected, text)
  const all = (weight: string, extra = {}) => (['claude', 'codex', 'antigravity'] as const).map(forced => pick(80, 80, { forced, weight, ...extra }).split(' ').slice(2).join(' '))
  assert.deepEqual(all('light'), ['haiku low', 'gpt-6-luna low', 'gemini-4-hydrogen-low low'])
  assert.deepEqual(all('heavy'), ['null high', 'null high', 'gemini-4-carbon-high high'])
  assert.deepEqual(all('medium', { models: () => [] }), ['null medium', 'null medium', 'null medium'], 'listede olmayan model istenmez')
  assert.deepEqual(all('light', { model: 'gemini-4-neon-high' })[2], 'gemini-4-neon-high high', 'elle seçilen model değişmez')
  assert.deepEqual(all('light', { model: 'gemini-4-neon-high', effort: 'low' })[2], 'gemini-4-neon-low low')
  assert.deepEqual(withEffort('gemini-4-carbon-medium', 'xhigh', models.antigravity), { model: 'gemini-4-carbon-high', effort: 'high' }, 'olmayan efor en yakın alta iner')
  assert.equal(pick(80, 80, { agent: { ...developer, model: 'ozel' }, weight: 'light' }), 'run codex ozel low')
})

test('ekip önerisi projeye, geçmişe ve isteğe uyar', () => {
  const list = agents.list()
  const id = (k: string) => list.find(a => a.builtinKey === k)!.id
  const suggest = (files: string[], pace: 'fast' | 'solid', focus: 'code' | 'design', used: [string, number][] = []) =>
    suggestTeam({ project: 'P', agents: list, files, pace, focus, used: new Map(used.map(([k, n]) => [id(k), n])) }).members.map(m => `${key(m.agentId)}${m.stage}`).join(' ')
  assert.equal(suggest(['a.css', 'b.html'], 'fast', 'code'), 'frontend1 review2')
  assert.equal(suggest(['a.go'], 'fast', 'code'), 'backend1 review2')
  assert.equal(suggest(['a.go'], 'fast', 'design'), 'design1 frontend2 review3')
  assert.equal(suggest(['a.go', 'b.css'], 'solid', 'code'), 'manager1 backend2 frontend3 review4 test4')
  assert.equal(suggest(['a.go'], 'fast', 'code', [['frontend', 4], ['docs', 3]]), 'frontend1 review2 docs3')
  assert.equal(suggest([], 'fast', 'code', [['frontend', 2]]), 'backend1 review2', 'iki adım alışkanlık sayılmaz')
})

test('eski hazır ekipler kalkar, değiştirilen kullanıcıda kalır', () => {
  const db = core()
  const first = new Agents(db.db, db.bus)
  const id = (k: string) => first.list().find(a => a.builtinKey === k)!.id
  retiredTeams.forEach((x, sort) => {
    db.db.insert('teams', { id: x.key, name: x.key === 'quick' ? 'Benim hızlım' : x.name, description: x.description, builtin_key: x.key, sort })
    x.members.forEach(([k, kind, stage], position) => db.db.insert('team_members', { team_id: x.key, agent_id: id(k), position, kind, stage, enabled: x.key === 'docs' && position ? 0 : 1 }))
  })
  assert.deepEqual(new Agents(db.db, db.bus).teams().map(x => [x.name, x.builtinKey]), [['Benim hızlım', null], ['Dokümantasyon', null]])
})

test('Antigravity grupları ayrı; süresi geçen kayıt dolu sayılır', () => {
  const q: QuotaState = { ...quota('antigravity', 10), rows: [...quota('antigravity', 10).rows, ...quota('antigravity', 70, 'Claude ve GPT').rows] }
  assert.equal(remaining(q, 'gemini-x').left, 10)
  assert.equal(remaining(q, 'claude-opus').left, 70)
  assert.equal(remaining(quota('codex', 0, '', now - 5), null).left, 100)
  assert.equal(remaining(undefined, null).left, null)
})

test('izin kapısı ve komut sınıfları', () => {
  const p = new Permissions(t.db, t.bus, t.settings)
  const project = t.projects.get(t.project.id)
  assert.equal(p.verdict(project, 'file.modify'), 'allow')
  assert.equal(p.verdict(project, 'file.delete'), 'ask')
  const limited = { ...project, settings: { ...project.settings, autonomy: 'limited' as const } }
  const full = { ...project, settings: { ...project.settings, autonomy: 'full' as const } }
  for (const action of ['command.run', 'package.install', 'package.remove'] as const) {
    assert.equal(p.verdict(limited, action, 'normal'), 'allow')
    assert.equal(p.verdict(limited, action, 'high'), 'ask')
    assert.equal(p.verdict(full, action, 'high'), 'allow')
  }
  for (const action of ['git.push', 'file.delete', 'mcp.call'] as const) {
    assert.equal(p.verdict(limited, action), 'ask')
    assert.equal(p.verdict(full, action), 'allow')
  }
  t.settings.set('permissions.git.push', 'deny')
  assert.equal(p.verdict(full, 'git.push'), 'deny')
  t.settings.set('permissions.git.push', 'ask')
  assert.equal(p.verdict({ ...project, settings: { ...project.settings, autonomy: 'ask' } }, 'file.create'), 'ask')
  for (const a of ['package.install', 'command.run', 'git.push', 'obsidian.write', 'git.commit'] as const) assert.equal(p.verdict(project, a), 'ask', a)
  const approval = p.request({ projectId: project.id, action: 'command.run', title: 'x', details: ['npm test'] })
  p.settle(approval.id, 'approved')
  assert.throws(() => p.settle(approval.id, 'approved'), /sonuçlandı/)
  const kinds: Record<string, string> = {
    'npm install zod': 'package.install normal', 'npm i -g x': 'package.install high', 'npm uninstall zod': 'package.remove normal', 'git -C a push': 'git.push high',
    'npm test': 'command.run normal', 'npm test && del /s /q C:\\': 'command.run high', 'del a.txt': 'command.run high', 'npx tsc --noEmit': 'command.run high', 'npm install a & calc': 'package.install high',
    'npm run build:deploy': 'command.run high', 'echo npm install a': 'command.run high', 'npm install a.tgz': 'package.install high',
    'npm run check': 'command.run normal', 'npm install --global a': 'package.install high'
  }
  for (const [c, k] of Object.entries(kinds)) { const r = classifyCommand(c); assert.equal(`${r.action} ${r.risk}`, k, c) }
})
