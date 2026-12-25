import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { readText, writeFiles } from '../helpers.ts'
import { groupSteps, readPlan } from '../../src/shared/plan.ts'
import { ProviderError } from '../../src/main/providers/types.ts'
import { fullTeam, studio } from '../studio.ts'

const base = { 'src/login.js': 'eski', 'src/button.css': '.btn{}', '.env': 'ANAHTAR=1', 'package.json': '{}' }
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

describe('görev motoru (sahte araçlarla)', { concurrency: 6 }, () => {
  it('uzun planı onaydan sonra aynı görevde uygular', async () => {
    const s = await studio(base)
    s.settings.set('tasks.crossReview', false)
    const plan = await s.wait(s.send('/plan API dosyasını değiştir [uzun-plan] [yaz:src/login.js=yeni]', { provider: 'codex' }).id)
    assert.equal(plan.planReady, true)
    assert.equal(readText(s.root, 'src/login.js'), 'eski')
    s.engine.decidePlan(plan.id, true)
    const done = await s.wait(plan.id, 'succeeded', 'failed')
    assert.equal(done.status, 'succeeded', done.error ?? '')
    assert.equal(readText(s.root, 'src/login.js'), 'yeni')
    assert.match(s.calls().at(-1)!.prompt, /PLAN-SONU/)
    assert.equal(done.planReady, false)
  })

  it('planı uygula görevi yeniden çalıştırıldığında ilk planda kalır', async () => {
    const s = await studio(base)
    const first = await s.wait(s.send('/plan API değişikliği [uzun-plan]', { provider: 'codex' }).id)
    const same = { conversationId: first.conversationId, provider: 'codex' as const }
    const applied = await s.wait(s.send('planı uygula', same).id)
    assert.equal(applied.status, 'succeeded', applied.error ?? '')
    assert.match(s.calls().at(-1)!.prompt, /## Uygulanacak plan[\s\S]*PLAN-SONU/)
    const second = await s.wait(s.send('/plan Menü değişikliği', same).id)
    assert.equal(second.planReady, true)
    const repeated = await s.wait(s.engine.rerun(applied.id).id)
    assert.notEqual(repeated.id, applied.id)
    assert.equal(repeated.status, 'succeeded', repeated.error ?? '')
    assert.match(s.calls().at(-1)!.prompt, /## Uygulanacak plan[\s\S]*PLAN-SONU/)
  })

  it('seçim kartıyla bekler, verilen seçenekle devam eder', async () => {
    const s = await studio(base)
    s.settings.set('tasks.crossReview', false)
    const task = await s.wait(s.send('API dosyasını düzelt [secim]', { provider: 'codex' }).id)
    assert.equal(task.status, 'approval')
    assert.deepEqual(task.choice?.options, ['CSV', 'JSON'])
    assert.throws(() => s.engine.chooseOption(task.id, 'eski-adım', 0), /beklemiyor/)
    assert.equal(s.reply(task).status, 'done')
    const unsubscribe = s.bus.on(event => {
      if (event.type === 'task' && event.task.id === task.id && event.task.status === 'queued') {
        assert.equal(s.reply(task).status, 'streaming')
      }
    })
    s.engine.chooseOption(task.id, task.choice!.stepId, 0)
    unsubscribe()
    const done = await s.wait(task.id, 'succeeded', 'failed')
    assert.equal(done.status, 'succeeded', done.error ?? '')
    assert.equal(s.reply(done).status, 'done')
    assert.match(s.calls().at(-1)!.prompt, /Biçim seçilsin mi\? → CSV/)
    assert.equal(done.choice, undefined)
  })

  it('tam izinde önerilen seçeneği seçip devam eder', async () => {
    const s = await studio(base)
    s.projects.update(s.project.id, { settings: { autonomy: 'full' } })
    const task = await s.wait(s.send('API dosyasını düzelt [secim]', { provider: 'codex' }).id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    assert.match(s.calls().at(-1)!.prompt, /Biçim seçilsin mi\? → JSON/)
    assert.equal(s.permissions.pending({ taskId: task.id }).length, 0)
  })

  it('hedef denetiminde eksik kalınca yeni tur açar', async () => {
    const s = await studio(base)
    s.settings.set('tasks.crossReview', false)
    s.settings.set('tasks.goalRounds', 2)
    const task = await s.wait(s.send('/goal API dosyasını düzelt [yaz:src/login.js=yeni]', { provider: 'codex' }).id, 'succeeded', 'failed')
    assert.equal(task.status, 'succeeded', task.error ?? '')
    assert.deepEqual(task.steps.map(step => step.kind), ['code', 'review', 'code', 'review'])
    assert.equal(readText(s.root, 'src/login.js'), 'yeni düzeltildi')
  })

  it('her hedef turunda aynı komut için yeniden onay alır ve sonucu değerlendirir', async () => {
    const s = await studio(base)
    s.settings.set('tasks.goalRounds', 2)
    s.settings.set('tasks.commandRounds', 1)
    const { id } = s.send('/goal API dosyasını düzelt [istek:echo deneme]', { provider: 'codex' })
    for (const approve of [true, false]) {
      const task = await s.wait(id)
      assert.equal(task.status, 'approval', task.error ?? '')
      const [approval] = s.permissions.pending({ taskId: id })
      assert.deepEqual(approval!.details, ['echo deneme'])
      await s.engine.decide(approval!.id, approve)
    }
    const done = await s.wait(id)
    assert.equal(done.status, 'failed')
    assert.match(done.error!, /Hedef 2 turda doğrulanamadı/)
    assert.deepEqual(done.steps.map(step => step.kind), ['code', 'code', 'review', 'code', 'code', 'review'])
    assert.equal(s.processes.list(s.project.id).length, 1)
  })

  it('başarısız hedef yeniden denendiğinde ilk turu sınırdan sayar', async () => {
    const s = await studio(base)
    s.settings.set('tasks.goalRounds', 1)
    const task = await s.wait(s.send('/goal API dosyasını düzelt [yaz:src/login.js=yeni]', { provider: 'codex' }).id)
    assert.equal(task.status, 'failed')
    s.engine.retry(task.id)
    const retry = await s.wait(task.id)
    assert.equal(retry.status, 'failed')
    assert.match(retry.error!, /Hedef 1 turda doğrulanamadı/)
    assert.deepEqual(retry.steps.map(step => step.kind), ['code', 'review'])
    assert.equal(readText(s.root, 'src/login.js'), 'yeni')
  })

  it('devam isteği yalnız aynı sohbetteki son geliştirme işini izler', async () => {
    const s = await studio(base)
    const first = await s.wait(s.send('Butonun rengini değiştir.').id)
    const same = { conversationId: first.conversationId }
    await s.wait(s.send('Merhaba', same).id)
    const next = await s.wait(s.send('devam et', same).id)
    assert.equal(next.route.write, true)
    assert.equal(next.steps.find(step => step.kind === 'code')!.agentId, first.steps.find(step => step.kind === 'code')!.agentId)
    const other = await s.wait(s.send('devam et').id)
    assert.equal(other.route.write, false)
  })

  it('kod görevi kopyada çalışır, projeye geri dönüş noktasıyla yazar', async () => {
    const s = await studio(base)
    const task = await s.wait(s.send('API dosyasını düzelt [yaz:src/login.js=yeni] [hafiza:Oturum çerezde tutulur]').id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    assert.equal(readText(s.root, 'src/login.js'), 'yeni')
    const call = s.calls().find(c => c.canWrite)!
    assert.equal(call.provider, 'codex')
    assert.ok(!call.cwd.startsWith(s.root), 'araç proje klasöründe çalışmaz')
    assert.ok(!fs.existsSync(path.join(call.cwd, '.env')), 'gizli dosya kopyaya girmez')
    assert.ok(!call.prompt.includes(s.root), 'gerçek yol söylenmez')
    assert.ok(['--ignore-user-config', 'apps', 'skills.include_instructions=false'].every(a => call.args.includes(a)), 'kullanıcı ayarı, hesap bağlantısı ve skill listesi kapalı')
    assert.equal(s.indexer.status(s.project.id).error, null)
    assert.match(call.prompt, /- src\/login\.js \(istekte adı geçiyor\)/)
    assert.equal(s.reply(task).status, 'done')
    assert.ok(!s.reply(task).content.includes('trio-hafiza'))
    assert.equal(s.memory.list(s.project.id).find(m => m.source === 'model')!.status, 'suggested')
    assert.ok(s.memory.list(s.project.id).some(m => m.category === 'summary' && m.files[0] === 'src/login.js'))
    const [checkpoint] = s.checkpoints.list(s.project.id, { taskId: task.id })
    s.checkpoints.revert(checkpoint!.id)
    assert.equal(readText(s.root, 'src/login.js'), 'eski')
    assert.deepEqual(s.notes, ['Görev bitti'])
  })

  it('sohbet asistanı selam dışında projeyi okur, yazamaz', async () => {
    const s = await studio(base)
    const task = await s.wait(s.send('kasayı tara oradan bak').id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    const call = s.calls().find(c => c.role === 'Sohbet Asistanı')!
    assert.equal(call.role, 'Sohbet Asistanı')
    assert.ok(call.args.some((a: string) => a.startsWith('Read,Glob,Grep')) && !call.canWrite)
    assert.match(call.prompt, /yalıtılmış kopyasıdır/)
  })

  it('selamlaşma proje dosyası görmez, tek asistan yanıtlar', async () => {
    const s = await studio(base)
    const task = await s.wait(s.send('Merhaba').id)
    assert.equal(task.status, 'succeeded')
    assert.equal(s.calls().length, 1)
    assert.equal(s.indexer.status(s.project.id).error, null)
    assert.deepEqual(fs.existsSync(s.calls()[0].cwd) ? fs.readdirSync(s.calls()[0].cwd) : [], [])
    assert.ok(s.calls()[0].args.includes('') && !s.calls()[0].canWrite)
  })

  it('ekip: aşama sırası, eşzamanlı adımlar, denetim sonrası tek düzeltme turu', async () => {
    const s = await studio(base)
    fullTeam(s.agents)
    const task = await s.wait(s.send('@ekip butonu düzelt [duzelt] [bekle:300] [yaz:src/button.css=.btn{color:red}]').id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    const calls = s.calls()
    assert.deepEqual(calls.map(c => c.role).slice(0, 2).sort(), ['Proje Yöneticisi', 'UI/UX Tasarımcısı'])
    const [plan, design] = task.steps
    assert.ok(plan!.stage === design!.stage && plan!.startedAt! < design!.finishedAt! && design!.startedAt! < plan!.finishedAt!, 'aynı aşama birlikte yürür')
    assert.equal(calls[2].role, 'Frontend Geliştirici')
    assert.ok(calls.find(c => c.role === 'Kod Denetçisi').prompt.includes('+.btn{color:red}'), 'denetçi farkı görür')
    assert.equal(calls.filter(c => c.fixing).length, 1)
    assert.equal(readText(s.root, 'src/button.css'), '.btn{color:red} düzeltildi')
    assert.equal(s.checkpoints.list(s.project.id).length, 1, 'proje bir kez yazılır')
  })

  it('ana asistan orta eforla çalışır ve her uzmana seçtiği model ile eforu atar', async () => {
    const s = await studio(base)
    await s.providers.discover()
    const flags = ({ args }: { args: string[] }) => [args[args.indexOf('--model') + 1], args[args.indexOf('--effort') + 1]]
    assert.equal((await s.wait(s.send('Merhaba').id)).status, 'succeeded')
    assert.deepEqual(flags(s.calls().at(-1)), ['claude-opus-5-6', 'medium'])

    s.settings.set('providers.coordinator', { provider: 'claude', model: 'opus' })
    fs.writeFileSync(path.join(s.dir, 'durum.json'), JSON.stringify({ assignments: [
      { position: 1, provider: 'claude', model: 'sonnet', effort: 'high', brief: 'API dosyasındaki değişikliği uygula.' }
    ] }))
    const task = await s.wait(s.send('API dosyasını düzelt [yaz:src/login.js=yeni]').id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    const [dispatch, worker, summary] = s.calls().slice(-3)
    assert.ok(dispatch.dispatch && summary.summary && !dispatch.canWrite && !summary.canWrite)
    assert.deepEqual(flags(dispatch), ['opus', 'medium'])
    assert.deepEqual(flags(worker), ['sonnet', 'high'])
    assert.deepEqual(flags(summary), ['opus', 'medium'])
    assert.match(worker.prompt, /Ana asistanın iş bölümü\nAPI dosyasındaki değişikliği uygula/)
    assert.equal(readText(s.root, 'src/login.js'), 'yeni')
    assert.equal(s.reply(task).content, 'Ana asistan sonucu.')
    const command = '```powershell\nnpm run dev\n```'
    const told = await s.wait(s.send(`API dosyasını düzelt [metin:${command}]`).id)
    assert.equal(s.reply(told).content, `Ana asistan sonucu.\n\n${command}`, 'kullanıcının çalıştıracağı komut özette kaybolmaz')

    const manual = await s.wait(s.send('API dosyasını düzelt', { effort: 'low' }).id)
    assert.equal(manual.steps.find(step => step.kind === 'code')?.effort, 'low')

    const backend = s.agents.list().find(a => a.builtinKey === 'backend')!
    s.agents.update(backend.id, { provider: 'codex', model: 'gpt-sahte' })
    const pinned = await s.wait(s.send('API dosyasını düzelt').id)
    assert.equal(pinned.status, 'succeeded', pinned.error ?? '')
    const code = pinned.steps.find(step => step.kind === 'code')!
    assert.equal(code.provider, 'codex')
    const call = s.calls().findLast(c => c.canWrite)
    assert.equal(call.args[call.args.indexOf('-m') + 1], 'gpt-sahte')
    assert.match(call.prompt, /API dosyasındaki değişikliği uygula/)
  })

  it('ana asistan orta eforla kalır, dağıtım dışındaki işlerde kota ve iş ağırlığı geçerlidir', async () => {
    const s = await studio(base, { claude: { h: 35 } })
    const input = { text: 'API dosyasını düzelt', attachments: [], files: [], teamId: null, agentId: null, model: null, effort: null, skip: [] }
    const preview = (text: string, provider: 'claude' | null) => s.engine.preview(s.project.id, { ...input, text, provider }).steps[0]!
    assert.equal(preview('Merhaba', null).effort, 'medium')
    const chat = { ...input, text: 'Merhaba', provider: 'claude' as const, model: 'sonnet' }
    const selected = s.engine.preview(s.project.id, chat).steps[0]!
    assert.deepEqual([selected.model, selected.effort], ['sonnet', 'medium'])
    assert.equal(s.engine.preview(s.project.id, { ...chat, effort: 'high' }).steps[0]!.effort, 'high')
    assert.equal(preview('/plan API değişikliği', null).effort, 'medium')
    assert.equal(preview(input.text, 'claude').effort, 'low')
    s.settings.set('tasks.crossReview', true)
    const task = await s.wait(s.send('API güvenlik kontrolünü düzelt [yaz:src/login.js=yeni]', { provider: 'codex' }).id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    assert.deepEqual(task.steps.map(step => [step.kind, step.effort]), [['code', 'high'], ['review', 'high']])
  })

  it('Ayrıca efor seçilmedikçe Antigravity modelinin eforu korunur', async t => {
    const s = await studio(base)
    const high = 'gemini-4-neon-high'
    t.mock.method(s.providers, 'models', () => [high, 'gemini-4-neon-medium'].map(id => ({ id, name: id })))
    const input = { text: 'API dosyasını düzelt', provider: 'antigravity' as const, attachments: [], files: [], teamId: null, agentId: null, model: null, effort: null, skip: [] }
    const selected = s.engine.preview(s.project.id, { ...input, model: high }).steps[0]!
    assert.deepEqual([selected.model, selected.effort], [high, 'high'])
    s.settings.set('providers.antigravity.medium', high)
    assert.equal(s.engine.preview(s.project.id, input).steps[0]!.model, high)
    s.settings.set('providers.coordinator', { provider: 'antigravity', model: high })
    assert.equal(s.engine.preview(s.project.id, { ...input, text: 'Merhaba', provider: null }).steps[0]!.model, high)
    assert.equal(s.engine.preview(s.project.id, { ...input, model: high, effort: 'medium' }).steps[0]!.model, 'gemini-4-neon-medium')
  })

  it('ana asistan kapalı bir aracı atarsa uzman kendi ayarlarıyla çalışır', async () => {
    const s = await studio(base)
    await s.providers.discover()
    s.settings.set('providers.coordinator', { provider: 'codex', model: 'gpt-sahte' })
    s.settings.set('providers.claude.enabled', false)
    s.settings.set('quota.switching', false)
    fs.writeFileSync(path.join(s.dir, 'durum.json'), JSON.stringify({ assignments: [
      { position: 1, provider: 'claude', model: 'sonnet', effort: 'xhigh', brief: 'API dosyasını düzelt.' }
    ] }))
    const task = await s.wait(s.send('API dosyasını düzelt').id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    assert.equal(task.steps[0]!.status, 'succeeded')
    const worker = task.steps.find(step => step.kind === 'code')!
    assert.deepEqual([worker.provider, worker.effort], ['codex', 'medium'])
  })

  it('dağıtım zaman aşımında, beklenmeyen hatada veya ana araç kapalıyken işçi devam eder', async t => {
    const s = await studio(base)
    s.settings.set('quota.switching', false)
    for (const failure of ['timeout', 'unknown', 'disabled'] as const) {
      if (failure === 'disabled') s.settings.set('providers.claude.enabled', false)
      else t.mock.method(s.providers, 'run', async () => { throw new ProviderError(failure, 'Dağıtım başarısız') }, { times: 1 })
      const task = await s.wait(s.send(`API dosyasını düzelt [yaz:src/login.js=${failure}]`).id)
      assert.equal(task.status, 'succeeded', task.error ?? '')
      assert.equal(task.steps[0]!.status, 'skipped')
      assert.ok(s.engine.events(task.id).some(e => e.type === 'warning' && /işi dağıtamadı/.test(String(e.data.text))))
      assert.equal(task.steps.find(step => step.kind === 'code')?.provider, 'codex')
      assert.equal(readText(s.root, 'src/login.js'), failure)
    }
  })

  it('iş listesi komuttan sonraki tura taşınır, yanıtta işaret kalmaz', async () => {
    const s = await studio(base)
    // [kal]: ikinci tur dosya değiştirirse komut yeniden istenir ve görev bir kez daha onay bekler.
    const text = 'butonu düzelt [liste:Oku|Yaz|Dene] [yarim] [kal] [yaz:src/button.css=x] [istek:echo tamam]'
    const { id } = s.send(text)
    let task = await s.wait(id)
    assert.deepEqual(readPlan(task.steps.map(x => x.text)).items.map(i => i.state), ['done', 'now', 'todo'])
    await s.engine.decide(s.permissions.pending()[0]!.id, true)
    task = await s.wait(id, 'succeeded', 'failed')
    assert.match(s.calls().findLast(c => c.canWrite).prompt, /İş listen var[\s\S]*1\. Oku \(bitti\)\n2\. Yaz \(sürüyor\)\n3\. Dene \(bekliyor\)/)
    assert.equal(groupSteps(task.steps.filter(step => step.kind === 'code')).length, 1, 'devam turu yeni iş sayılmaz')
    assert.deepEqual(readPlan(task.steps.map(x => x.text)).items.map(i => i.state), ['done', 'done', 'done'])
    assert.doesNotMatch(s.reply(task).content, /trio-liste|TRIO-ADIM/)
  })

  it('kodu yazandan başka asistan denetler; bulduğu hata yazılmadan düzelir, denetim düşerse iş kaybolmaz', async () => {
    const s = await studio(base)
    s.settings.set('tasks.crossReview', true)
    const run = async (text: string, extra = {}) => { const task = await s.wait(s.send(text, extra).id); assert.equal(task.status, 'succeeded', task.error ?? ''); return task.steps.filter(step => step.kind !== 'chat') }
    const shape = (steps: { kind: string }[]) => steps.map(x => x.kind).join()
    for (const provider of ['claude', 'codex', 'antigravity'] as const) {
      const text = `butonu düzelt [yaz:src/button.css=${provider}]`
      const steps = await run(text, { provider })
      assert.equal(shape(steps), 'code,review')
      assert.equal(steps[0]!.provider, provider)
      assert.notEqual(steps[1]!.provider, provider, 'yazan kendini denetlemez')
      assert.equal(s.engine.preview(s.project.id, { text, provider, attachments: [], files: [], teamId: null, agentId: null, model: null, effort: null, skip: [] }).review, steps[1]!.provider, 'göndermeden önce doğru gösterilir')
    }
    assert.equal(shape(await run('butonu düzelt [duzelt] [yaz:src/button.css=hatali]')), 'code,review,code')
    assert.equal(readText(s.root, 'src/button.css'), 'hatali düzeltildi')
    assert.equal(shape(await run('butonu düzelt')), 'code', 'değişiklik yoksa denetim kota harcamaz')
    assert.equal(shape(await run('src/login.js dosyasını incele')), 'review')
    const state = path.join(s.dir, 'durum.json')
    const old = fs.readFileSync(state, 'utf8')
    fs.writeFileSync(state, JSON.stringify({ ...JSON.parse(old), fail: 'unknown', failIn: 'review' }))
    assert.deepEqual((await run('butonu düzelt [yaz:src/button.css=kalir]')).map(x => x.status), ['succeeded', 'skipped'])
    assert.equal(readText(s.root, 'src/button.css'), 'kalir')
    fs.writeFileSync(state, old)
    s.settings.set('providers.claude.enabled', false)
    s.settings.set('providers.antigravity.enabled', false)
    assert.deepEqual((await run('butonu düzelt [yaz:src/button.css=tek]')).map(x => x.provider), ['codex', 'codex'], 'başkası yoksa aynı asistan denetler')
  })

  it('kota biterse iz bırakmadan diğer asistana geçer', async () => {
    const s = await studio(base)
    const task = await s.wait(s.send('sunucu dosyasını düzelt [hata:codex:quota] [yaz:src/login.js=claude yazdı]').id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    assert.deepEqual(s.calls().filter(c => !c.dispatch && !c.summary).map(c => c.provider), ['codex', 'claude'])
    assert.equal(task.steps.find(step => step.kind === 'code')!.provider, 'claude')
    assert.ok(s.engine.events(task.id).some(e => e.type === 'switch' && /Codex yanıt veremedi/.test(String(e.data.text))))
    assert.equal(s.checkpoints.list(s.project.id).length, 1)
  })

  it('bağlantı hatası bir kez yenilenir, sonra seçenekler tükenince durur', async () => {
    const s = await studio(base)
    const task = await s.wait(s.send('sunucu dosyasını düzelt [hata:codex:network] [hata:claude:network] [hata:antigravity:auth]').id)
    assert.equal(task.status, 'failed')
    assert.deepEqual(s.calls().filter(c => !c.dispatch).map(c => c.provider), ['codex', 'codex', 'claude', 'antigravity'])
    assert.equal(s.reply(task).status, 'error')
    assert.equal(readText(s.root, 'src/login.js'), 'eski')
  })

  it('eşzamanlı adımlardan biri düşünce öbürünün sonucu saklanır, arkada çalışan kalmaz', async () => {
    const s = await studio(base)
    const by = (key: string) => s.agents.list().find(a => a.builtinKey === key)!.id
    const team = s.agents.saveTeam(null, { name: 'Araştırma', description: '', members: ['architect', 'docs'].map(key => ({ agentId: by(key), kind: 'research' as const, stage: 1, enabled: true })) }).id
    const { id } = s.send('oturum yapısını araştır [hata:claude:unknown] [bekle:antigravity:900] [bekle:codex:900]', { teamId: team })
    const task = await s.wait(id)
    assert.equal(task.status, 'failed')
    assert.deepEqual(task.steps.map(x => x.status).sort(), ['failed', 'succeeded'], 'görev, son adım bitince sonuçlanır')
    const before = s.calls().length
    s.engine.retry(id)
    await s.wait(id)
    assert.equal(s.calls().length, before + 1, 'yalnız düşen adım yinelenir')
  })

  it('internet yokken araç hiç başlatılmaz; bağlanınca kaldığı yerden sürer', async () => {
    const s = await studio(base)
    s.internet.on = false
    const { id } = s.send('sunucu dosyasını düzelt [yaz:src/login.js=yeni]')
    const waiting = await s.wait(id)
    assert.equal(waiting.status, 'paused')
    assert.match(waiting.note!, /İnternet bağlantısı yok/)
    assert.equal(s.calls().length, 0)
    s.internet.on = true
    s.engine.resume(id)
    assert.equal((await s.wait(id, 'succeeded', 'failed')).status, 'succeeded')
    assert.equal(readText(s.root, 'src/login.js'), 'yeni')
  })

  it('görev sürerken kopan internet: araç ne derse desin görev duraklar, biten adımlar kalır', async () => {
    const s = await studio(base)
    fullTeam(s.agents)
    const { id } = s.send('@ekip butonu düzelt [yaz:src/button.css=.btn{color:red}] [bekle:300]')
    while (!s.engine.get(id).steps.some(x => x.kind === 'code' && x.status === 'running')) await sleep(10)
    const done = s.engine.get(id).steps.filter(x => x.status === 'succeeded').length
    // Bağlantı kopunca araç internetten değil oturumdan yakınır.
    s.internet.on = false
    fs.writeFileSync(path.join(s.dir, 'durum.json'), JSON.stringify({ fail: 'auth' }))
    const waiting = await s.wait(id, 'paused', 'failed', 'succeeded')
    assert.equal(waiting.status, 'paused', waiting.error ?? '')
    assert.ok(done > 0 && waiting.steps.filter(x => x.status === 'succeeded').length >= done)
    assert.equal(readText(s.root, 'src/button.css'), '.btn{}', 'projeye yarım iş yazılmaz')
    s.internet.on = true
    fs.writeFileSync(path.join(s.dir, 'durum.json'), '{}')
    s.engine.resume(id)
    assert.equal((await s.wait(id, 'succeeded', 'failed')).status, 'succeeded')
    assert.match(readText(s.root, 'src/button.css'), /red/)
  })

  it('internet yokken kota göstergesi aracın teknik hatasını değil nedeni yazar', async () => {
    const s = await studio(base)
    s.internet.on = false
    fs.writeFileSync(path.join(s.dir, 'durum.json'), 'bozuk')
    await s.providers.refreshQuota('antigravity', 0)
    assert.equal(s.providers.quotas().find(q => q.provider === 'antigravity')!.error, 'İnternet bağlantısı yok.')
  })

  it('silme onay ister; ret dosyayı korur, onay siler', async () => {
    const s = await studio(base)
    const first = await s.wait(s.send('kodu temizle [sil:src/login.js] [yaz:a.txt=1]').id)
    assert.equal(first.status, 'approval')
    assert.equal(readText(s.root, 'a.txt'), '1')
    await s.engine.decide(s.permissions.pending()[0]!.id, false)
    assert.equal((await s.wait(first.id, 'succeeded', 'failed')).status, 'succeeded')
    assert.ok(fs.existsSync(path.join(s.root, 'src/login.js')))
    const second = await s.wait(s.send('kodu temizle [sil:src/login.js]').id)
    await s.engine.decide(s.permissions.pending()[0]!.id, true)
    assert.equal((await s.wait(second.id, 'succeeded', 'failed')).status, 'succeeded')
    assert.ok(!fs.existsSync(path.join(s.root, 'src/login.js')))
  })

  it('iptal aracı durdurur, projeye hiçbir şey yazmaz', async () => {
    const s = await studio(base)
    const { id } = s.send('sunucu dosyasını düzelt [yaz:src/login.js=x] [bekle:20000]')
    while (!s.calls().length) await sleep(20)
    s.engine.cancel(id)
    const task = await s.wait(id)
    assert.equal(task.status, 'cancelled')
    assert.equal(readText(s.root, 'src/login.js'), 'eski')
    s.engine.retry(id)
    s.engine.cancel(id)
    assert.equal((await s.wait(id, 'cancelled')).attempt, 2)
  })

  it('görev sürerken dışarıda değişen dosya ezilmez', async () => {
    const s = await studio(base)
    const { id } = s.send('sunucu dosyasını düzelt [yaz:src/login.js=asistan] [bekle:700]')
    while (!s.calls().length) await sleep(20)
    writeFiles(s.root, { 'src/login.js': 'kullanıcı' })
    const task = await s.wait(id)
    assert.equal(task.status, 'approval')
    assert.match(task.note!, /dışarıda değişti/)
    assert.equal(readText(s.root, 'src/login.js'), 'kullanıcı')
    const [checkpoint] = s.checkpoints.list(s.project.id)
    s.checkpoints.apply(checkpoint!.id, { force: true })
    await s.engine.checkpointSettled(checkpoint!.id)
    assert.equal((await s.wait(id, 'succeeded', 'failed')).status, 'succeeded')
    assert.equal(readText(s.root, 'src/login.js'), 'asistan')
  })

  it('aynı dosyadaki görev bekler, farklı dosyadakiler birlikte yürür', async () => {
    const s = await studio(base)
    const a = s.send('login.js düzelt [yaz:src/login.js=a] [bekle:900]')
    const b = s.send('button.css düzelt [yaz:src/button.css=b] [bekle:900]')
    const c = s.send('login.js tekrar düzelt [yaz:src/login.js=c]')
    await sleep(700)
    assert.match(String(s.engine.get(c.id).note), /aynı dosyalarda/)
    await Promise.all([a, b, c].map(t => s.wait(t.id, 'succeeded')))
    const calls = s.calls()
    assert.ok(Math.abs(calls[0].at - calls[1].at) < 700, 'a ve b eşzamanlı')
    assert.equal(readText(s.root, 'src/login.js'), 'c')
  })

  it('kapanan uygulama: görev kurtarma ister, kaldığı yerden sürer', async () => {
    const s = await studio(base)
    const { id } = s.send('sunucu dosyasını düzelt [yaz:src/login.js=son] [bekle:400]')
    while (!s.calls().length) await sleep(20)
    await s.engine.stop()
    assert.equal(s.engine.get(id).status, 'recovery')
    assert.equal(readText(s.root, 'src/login.js'), 'eski')
    const next = s.make()
    next.start()
    assert.equal(next.get(id).status, 'recovery', 'kendiliğinden kota harcamaz')
    next.resume(id)
    await s.wait(id, 'succeeded')
    assert.equal(readText(s.root, 'src/login.js'), 'son')
    await next.stop()
  })

  it('komut isteği yalnız onayla ve bir kez çalışır', async () => {
    const s = await studio(base)
    s.settings.set('tasks.commandRounds', 0)
    const task = await s.wait(s.send('sunucu dosyasını düzelt [istek:echo merhaba> kanit.txt]').id)
    assert.equal(task.status, 'succeeded')
    const [approval] = s.permissions.pending()
    assert.equal(approval!.risk, 'high')
    assert.ok(!fs.existsSync(path.join(s.root, 'kanit.txt')))
    await s.engine.decide(approval!.id, true)
    await assert.rejects(s.engine.decide(approval!.id, true), /sonuçlandı/)
    while (!s.processes.list(s.project.id)[0]?.finishedAt) await sleep(20)
    assert.match(readText(s.root, 'kanit.txt'), /merhaba/)
  })

  it('onaydan sonra aynı görevi sürdürür ve biten komutu yinelemez', async () => {
    const s = await studio(base)
    const task = await s.wait(s.send('API dosyasını düzelt [istek:echo tamam> sonuc.txt]').id)
    assert.equal(task.status, 'approval')
    const reply = s.conversations.messages(task.conversationId).messages.find(m => m.id === task.replyId)
    assert.equal(reply?.status, 'streaming')
    assert.equal(reply?.content, '')
    const before = s.calls().filter(c => !c.summary).length
    await s.engine.decide(s.permissions.pending()[0]!.id, true)
    const done = await s.wait(task.id, 'succeeded', 'failed')
    assert.equal(done.status, 'succeeded', done.error ?? '')
    assert.equal(s.calls().filter(c => !c.summary).length, before + 1)
    assert.equal(s.permissions.pending().length, 0)
    assert.equal(s.processes.list(s.project.id).length, 1)
    assert.match(readText(s.root, 'sonuc.txt'), /tamam/)
  })

  it('dosya değişince önceden geçen komut yeniden çalışır: test eski çıktıyı sınamaz', async () => {
    const s = await studio({
      ...base,
      'a.mjs': "import fs from 'node:fs'\nfs.copyFileSync('src/login.js', 'cikti.txt')\n",
      'b.mjs': "import fs from 'node:fs'\nprocess.exit(fs.readFileSync('cikti.txt', 'utf8').includes('düzeltildi') ? 0 : 1)\n"
    })
    s.projects.update(s.project.id, { settings: { autonomy: 'full' } })
    // İlk turda a geçer, b düşer. Düzeltme turunda a atlanırsa b eski çıktıyı görür ve hiç geçemez.
    const { id } = s.send('API dosyasını düzelt [yaz:src/login.js=yeni] [istek:node a.mjs] [istek:node b.mjs]', { provider: 'codex' })
    const done = await s.wait(id, 'succeeded', 'failed')
    assert.equal(done.status, 'succeeded', done.error ?? '')
    const ran = s.processes.list(s.project.id).toReversed()
    assert.deepEqual(ran.map(p => [p.command, p.exitCode]), [['node a.mjs', 0], ['node b.mjs', 1], ['node a.mjs', 0], ['node b.mjs', 0]], 'son turda dosya değişmediği için komut yinelenmez')
  })

  it('plan komut onayını bekler ve aynı görevde devam eder', async () => {
    const s = await studio(base)
    const task = await s.wait(s.send('/plan API değişikliğini planla [istek:echo tamam]').id)
    assert.equal(task.status, 'approval')
    await s.engine.decide(s.permissions.pending()[0]!.id, true)
    const done = await s.wait(task.id, 'succeeded')
    assert.equal(done.steps.at(-1)?.kind, 'plan')
    assert.equal(done.steps.length, task.steps.length + 1)
    assert.equal(s.permissions.pending().length, 0)
  })

  it('plan uygulanırken planda reddedilen komut için yeniden onay ister', async () => {
    const s = await studio(base)
    const { id } = s.send('/plan API değişikliğini planla [istek:echo deneme]', { provider: 'codex' })
    assert.equal((await s.wait(id)).status, 'approval')
    const [first] = s.permissions.pending({ taskId: id })
    await s.engine.decide(first!.id, false)
    assert.equal((await s.wait(id)).planReady, true)
    s.engine.decidePlan(id, true)
    assert.equal((await s.wait(id)).status, 'approval')
    const [second] = s.permissions.pending({ taskId: id })
    assert.notEqual(second!.id, first!.id)
    assert.deepEqual(second!.details, first!.details)
    await s.engine.decide(second!.id, true)
    assert.equal((await s.wait(id)).status, 'succeeded')
    assert.equal(s.processes.list(s.project.id).length, 1)
  })

  it('ret sonrasında komutu çalıştırmadan ve tekrar sormadan devam eder', async () => {
    const s = await studio(base)
    const task = await s.wait(s.send('API dosyasını düzelt [istek:echo deneme]').id)
    const before = s.calls().filter(c => !c.summary).length
    await s.engine.decide(s.permissions.pending()[0]!.id, false)
    await s.wait(task.id, 'succeeded')
    assert.equal(s.calls().filter(c => !c.summary).length, before + 1)
    assert.equal(s.permissions.pending().length, 0)
    assert.equal(s.processes.list(s.project.id).length, 0)
  })

  it('salt okunur görev yazamaz ve özel profil seçilen işlemi engeller', async () => {
    const s = await studio(base)
    s.projects.update(s.project.id, { settings: { autonomy: 'readonly' } })
    const task = await s.wait(s.send('API dosyasını düzelt [yaz:src/login.js=yeni]').id)
    assert.equal(task.route.write, false)
    assert.equal(readText(s.root, 'src/login.js'), 'eski')
    s.projects.update(s.project.id, { settings: { autonomy: 'custom', denied: ['file.create'] } })
    const project = s.projects.get(s.project.id)
    assert.equal(s.permissions.verdict(project, 'file.create'), 'deny')
    assert.equal(s.permissions.verdict(project, 'file.modify'), 'ask')
  })

  it('bütün kotalar bitince bekler, yenilenince sürer', async () => {
    const zero = { claude: { h: 0 }, codex: { h: 0 }, antigravity: { h: 0 } }
    const s = await studio(base, zero)
    s.engine.start()
    const task = await s.wait(s.send('sunucu dosyasını düzelt [yaz:src/login.js=y]').id)
    assert.equal(task.status, 'quota')
    assert.equal(s.calls().length, 0)
    s.setQuota({})
    await s.providers.refreshQuota('codex', 0)
    assert.equal((await s.wait(task.id, 'succeeded')).steps[0]!.provider, 'codex')
  })

  it('görev sürerken limit dolar ve başka asistan yoksa görev düşmez, yenilenince sürer', async () => {
    const s = await studio(base)
    s.settings.set('providers.claude.enabled', false)
    s.settings.set('providers.antigravity.enabled', false)
    s.engine.start()
    const state = (h: number, fail?: string) => fs.writeFileSync(path.join(s.dir, 'durum.json'), JSON.stringify({ quota: { codex: { h } }, fail }))
    state(0, 'quota')
    const task = await s.wait(s.send('sunucu dosyasını düzelt [yaz:src/login.js=y]').id)
    assert.equal(task.status, 'quota', task.error ?? '')
    assert.match(task.note!, /Codex.*Yenilenme/)
    state(100)
    await s.providers.refreshQuota('codex', 0)
    assert.equal((await s.wait(task.id, 'succeeded')).steps[0]!.provider, 'codex')

    // Araç "doldu" derken gösterge birkaç yüzde kalmış diyebilir: aynı araca art arda gidilmez, sürdürme kullanıcıda kalır.
    state(2, 'quota')
    const again = await s.wait(s.send('sunucu dosyasını düzelt [yaz:src/login.js=z]').id)
    assert.equal(again.status, 'quota', again.error ?? '')
    assert.match(again.note!, /Codex limiti doldu/)
    const count = s.calls().length
    for (let i = 0; i < 3; i++) await s.providers.refreshQuota('codex', 0)
    await sleep(200)
    assert.deepEqual([s.engine.get(again.id).status, s.calls().length], ['quota', count])
    state(100)
    await s.engine.resume(again.id)
    await s.wait(again.id, 'succeeded')
  })

  it('kota beklerken veya düşünce önceki adımların işi kaybolmaz', async () => {
    const s = await studio(base)
    const state = (fail?: string, failIn?: string) => fs.writeFileSync(path.join(s.dir, 'durum.json'), JSON.stringify({ fail, failIn }))
    const resumed = async (id: string) => { state(); await s.engine.resume(id); return s.wait(id, 'succeeded') }

    // Belge yazıldı, denetim limitte kaldı.
    state('quota', 'review')
    const doc = await s.wait(s.send('@ekip kurulum belgesini yaz [yaz:docs/kurulum.md=belge]').id)
    assert.deepEqual([doc.status, doc.steps.map(x => x.status)], ['quota', ['succeeded', 'waiting']], doc.error ?? '')
    await resumed(doc.id)
    assert.equal(readText(s.root, 'docs/kurulum.md').trim(), 'belge')

    // Doğrulama düştü, düzeltme turu limitte kaldı: sürdürünce neyi düzelteceğini yine bilir.
    s.projects.update(s.project.id, { settings: { verify: [{ id: 'v', command: `node -e "process.exit(require('fs').readFileSync('src/login.js','utf8').includes('düzeltildi')?0:1)"`, approved: true, auto: true }] } })
    state('quota', 'fixing')
    const fix = await s.wait(s.send('sunucu dosyasını düzelt [yaz:src/login.js=x]').id)
    assert.deepEqual([fix.status, fix.steps.filter(step => step.kind !== 'chat').map(x => x.status)], ['quota', ['succeeded', 'waiting']], fix.error ?? '')
    assert.equal((await resumed(fix.id)).note, null)
    assert.match(s.calls().findLast(call => call.fixing).prompt, /## Giderilecek sorun[\s\S]*başarısız oldu \(çıkış kodu 1\)/)
    assert.equal(readText(s.root, 'src/login.js'), 'x düzeltildi')
  })

  it('eşzamanlı adımlardan biri kota beklerken öbürü düşerse görev eksik adımla sürmez', async () => {
    const s = await studio(base, { claude: { h: 0 } })
    s.settings.set('quota.switching', false)
    fullTeam(s.agents)
    s.agents.update(s.agents.list().find(a => a.builtinKey === 'manager')!.id, { provider: 'claude' })
    s.agents.update(s.agents.list().find(a => a.builtinKey === 'design')!.id, { provider: 'antigravity' })
    const task = await s.wait(s.send('@ekip butonu düzelt [hata:antigravity:unknown]').id)
    assert.deepEqual([task.status, task.steps.slice(0, 2).map(x => x.status)], ['failed', ['waiting', 'failed']], task.note ?? '')
  })

  it('yarım kalan adım geri alınırken kullanıcının araya giren değişikliği ezilmez', async () => {
    const s = await studio(base)
    fullTeam(s.agents)
    const { id } = s.send('@ekip sunucu dosyasını düzelt [yaz:src/login.js=asistan] [hata:antigravity:quota]')
    while (!s.engine.get(id).steps.some(x => x.kind === 'code' && x.status === 'succeeded')) await sleep(10)
    writeFiles(s.root, { 'src/login.js': 'kullanıcı' })
    const task = await s.wait(id)
    assert.equal(task.steps.find(x => x.kind === 'test')!.provider, 'codex', 'ilk araç limitte düştü')
    assert.equal(task.status, 'approval', task.error ?? '')
    assert.equal(readText(s.root, 'src/login.js'), 'kullanıcı')
  })

  it('dosya açamayan asistan, önceki adımın yazdığını ve test düzenini görür', async () => {
    const s = await studio({ ...base, 'package.json': '{ "scripts": { "test": "vitest" } }' })
    fullTeam(s.agents)
    const task = await s.wait(s.send('@ekip sunucu dosyasını düzelt [yaz:src/yepyeni.js=ilk hali]').id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    const { provider, prompt } = s.calls().find(c => c.role === 'Test Uzmanı')
    assert.equal(provider, 'antigravity')
    assert.match(prompt, /### src\/yepyeni\.js\nilk hali/)
    assert.match(prompt, /### package\.json\n.*vitest/)
  })

  it('araçsız asistan metin bloklarıyla yazar; gizli dosya yazılmaz', async () => {
    const s = await studio(base)
    const task = await s.wait(s.send('@Antigravity login.js düzelt [yaz:src/login.js=gemini] [yaz:.env=SIZINTI]').id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    assert.equal(readText(s.root, 'src/login.js'), 'gemini\n')
    assert.equal(readText(s.root, '.env'), 'ANAHTAR=1')
    assert.ok(s.calls()[0].prompt.includes('### src/login.js\neski'))
    assert.ok(s.engine.events(task.id).some(e => e.type === 'warning' && String(e.data.text).includes('.env')))
    assert.ok(!s.reply(task).content.includes('@@trio'))
  })

  it('klasör adıyla yok sayılan bir dosya silinmiş sanılmaz: git çalışma klasörünün bağı durur', async () => {
    const files = { 'dal/.git': 'gitdir: D:/ana/.git/worktrees/dal', 'araclar/build': 'betik' }
    const s = await studio({ ...base, ...files })
    const task = await s.wait(s.send('sunucu dosyasını düzelt [yaz:src/login.js=yeni]').id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    assert.equal(readText(s.root, 'src/login.js'), 'yeni')
    for (const [file, text] of Object.entries(files)) assert.ok(fs.existsSync(path.join(s.root, file)) && readText(s.root, file) === text, file)
    assert.deepEqual(s.checkpoints.list(s.project.id).flatMap(c => c.files.map(f => f.path)), ['src/login.js'])
  })

  it('Antigravity proje kopyasında açılmaz: klasördeki kanca ve MCP ayarı çalışmaz', async () => {
    const s = await studio({ ...base, '.agents/hooks.json': '{}', '.agents/mcp_config.json': '{}' })
    const task = await s.wait(s.send('sunucu dosyasını düzelt [yaz:src/login.js=yeni]', { provider: 'antigravity' }).id)
    assert.equal(task.status, 'succeeded', task.error ?? '')
    const [call] = s.calls()
    assert.ok(call.cwd.startsWith(path.join(s.dir, 'bos')), 'boş klasörde çalışır')
    assert.equal(readText(s.root, 'src/login.js'), 'yeni\n')
  })

  it('seçilen skill bütün araçlara gider; klasörü yalnız dosya açabilen araca kopyalanır, projeye yazılmaz', async () => {
    const s = await studio(base)
    const header = '---\ndescription: Düğme kuralları\n---\n'
    writeFiles(path.join(s.dir, 'ev'), { '.claude/skills/dugme/SKILL.md': `${header}Düğme YEŞİL olur.`, '.claude/skills/dugme/ref/renk.md': 'yeşil', '.agents/skills/oteki/SKILL.md': `${header}ÖTEKİ METİN` })
    s.settings.set('skills.auto', s.skills.list(null).map(k => k.id))
    const seen: Record<string, any> = {}
    for (const provider of ['claude', 'codex', 'antigravity'] as const) {
      const task = await s.wait(s.send(`/dugme sunucu dosyasını düzelt [yaz:src/login.js=${provider}]`, { provider }).id)
      assert.equal(task.status, 'succeeded', task.error ?? '')
      seen[provider] = s.calls().at(-1)
      assert.match(seen[provider].prompt, /## Seçilen skill: dugme[^]*<skill>\nDüğme YEŞİL olur\.\n<\/skill>/)
      if (provider !== 'antigravity') assert.ok(!seen[provider].prompt.includes('ÖTEKİ METİN'), 'dosya açabilen araca metin eklenmez')
      assert.ok(s.engine.events(task.id).some(e => e.type === 'context' && e.data.skill === 'dugme'))
      if (provider !== 'antigravity') assert.ok(fs.existsSync(path.join(seen[provider].cwd, '.trio-ek/skill/dugme/ref/renk.md')), 'skill dosyaları kopyada durur')
    }
    assert.match(seen.codex.prompt, /- oteki: Düğme kuralları → \.trio-ek\/skill\/oteki\/SKILL\.md/)
    assert.ok(!seen.antigravity.prompt.includes('.trio-ek'), 'dosya açamayan araca yol verilmez')
    assert.match(seen.antigravity.prompt, /- oteki: Düğme kuralları\n<skill>\nÖTEKİ METİN\n<\/skill>/, 'onun yerine açık skill metniyle gider')
    assert.ok(!fs.existsSync(path.join(s.root, '.trio-ek')))
    // Skill seçilmeyen sonraki görev eskisinin dosyalarını görmez.
    s.settings.set('skills.auto', [])
    await s.wait(s.send('sunucu dosyasını düzelt [yaz:src/login.js=son]', { provider: 'claude' }).id)
    assert.ok(!fs.existsSync(path.join(s.calls().at(-1).cwd, '.trio-ek')))
  })

  it('görev beklerken silinen skill açık hatayla durur', async () => {
    const s = await studio(base)
    writeFiles(path.join(s.dir, 'ev'), { '.claude/skills/gecici/SKILL.md': 'metin' })
    const first = s.send('merhaba [bekle:500]')
    const { id } = s.send('/gecici sunucu dosyasını düzelt', { conversationId: first.conversationId })
    fs.rmSync(path.join(s.dir, 'ev'), { recursive: true })
    const task = await s.wait(id)
    assert.deepEqual([task.status, task.error], ['failed', '"gecici" adlı skill artık yok.'])
  })

  it('onaylı doğrulama başarısızsa bir kez düzeltir, yine olmazsa söyler', async () => {
    const s = await studio(base)
    s.projects.update(s.project.id, { settings: { verify: [{ id: 'v', command: `node -e "process.exit(require('fs').readFileSync('src/login.js','utf8').includes('düzeltildi')?0:1)"`, approved: true, auto: true }] } })
    const ok = await s.wait(s.send('sunucu dosyasını düzelt [yaz:src/login.js=x]').id)
    assert.equal(ok.note, null)
    assert.deepEqual(s.engine.events(ok.id).filter(e => e.type === 'verify').map(e => e.data.exitCode), [1, 0])
    s.projects.update(s.project.id, { settings: { verify: [{ id: 'v', command: 'exit 3', approved: true, auto: true }] } })
    const bad = await s.wait(s.send('sunucu dosyasını düzelt [yaz:src/login.js=z]').id)
    assert.match(bad.note!, /Doğrulama başarısız/)
    const same = await s.wait(s.send('sunucu dosyasını düzelt [kal] [yaz:src/login.js=q]').id)
    assert.match(same.note!, /Doğrulama başarısız/, 'düzeltme turu bir şey değiştirmese de sonuç saklanmaz')
  })

  it('API anahtarı araca yalnız ayar açıkken geçer', async () => {
    process.env.ANTHROPIC_API_KEY = 'deneme'
    const s = await studio(base)
    await s.wait(s.send('Merhaba').id)
    s.settings.set('providers.apiKeys', true)
    await s.wait(s.send('Merhaba').id)
    delete process.env.ANTHROPIC_API_KEY
    assert.deepEqual(s.calls().map(c => c.keys), [[], ['ANTHROPIC_API_KEY']])
  })

  it('hiçbir dosya değişmediyse görev bunu söyler; dosya okumak yasaklanmaz', async () => {
    const s = await studio(base)
    const idle = await s.wait(s.send('sunucu dosyasını düzelt').id)
    assert.equal(idle.note, 'Dosya değişmedi')
    assert.deepEqual(s.notes, ['Görev bitti. Dosya değişmedi'])
    const worker = s.calls().find(call => !call.dispatch && !call.summary)!
    assert.equal(worker.provider, 'codex')
    assert.match(worker.prompt, /okumak ve aramak için araçlarını ve salt okunur komutları kullan/)
  })

  it('çift gönderim tek görev; yeniden üret, düzenle, bağımlılık, duraklat', async () => {
    const s = await studio(base)
    const chat = s.conversations.create(s.project.id).id
    const one = s.send('Merhaba', { id: 'ayni', conversationId: chat })
    assert.equal(s.send('Merhaba', { id: 'ayni', conversationId: chat }).id, one.id)
    await s.wait(one.id)
    const again = s.engine.regenerate(one.replyId)
    await s.wait(again.id)
    assert.equal(s.conversations.messages(chat).messages.length, 2)
    await s.wait(s.engine.editAndSend('ayni', 'Selam').id)
    assert.deepEqual(s.conversations.messages(chat).messages.map(m => m.role), ['user', 'assistant'])
    const first = s.send('sunucu dosyasını düzelt [bekle:300] [yaz:b.txt=1]')
    const second = s.send('api düzelt [yaz:c.txt=1]', { dependsOn: [first.id] })
    assert.equal(s.engine.get(second.id).status, 'queued')
    s.engine.update(second.id, { priority: 1 })
    assert.equal(s.engine.get(second.id).priority, 1)
    s.engine.pause(second.id)
    await s.wait(first.id, 'succeeded')
    assert.equal(s.engine.get(second.id).status, 'paused')
    assert.deepEqual(s.engine.taskCounts().map(row => ({ ...row })), [{ projectId: s.project.id, status: 'paused', total: 1 }])
    assert.throws(() => s.engine.update(second.id, { priority: -1 }), /sırada değil/)
    s.engine.resume(second.id)
    await s.wait(second.id, 'succeeded')
    assert.deepEqual(s.engine.taskCounts(), [])
  })

  it('eski yanıt yerinde yenilenir; gönderilemeyen istek sohbeti değiştirmez', async () => {
    const s = await studio()
    const chat = s.conversations.create(s.project.id).id
    const first = await s.wait(s.send('Merhaba', { id: 'bir', conversationId: chat }).id)
    await s.wait(s.send('Selam', { id: 'iki', conversationId: chat }).id)
    const again = await s.wait(s.engine.regenerate(first.replyId).id)
    const ids = () => s.conversations.messages(chat).messages.map(m => m.id)
    const before = ids()
    assert.deepEqual([before.length, before[1]], [4, again.replyId])
    fs.renameSync(s.root, s.root + '-tasindi')
    assert.throws(() => s.engine.regenerate(again.replyId), /yeniden bağla/)
    assert.throws(() => s.engine.editAndSend('bir', 'Değişti'), /yeniden bağla/)
    assert.deepEqual(ids(), before)
    assert.equal(s.conversations.message('bir').content, 'Merhaba')
  })
})
