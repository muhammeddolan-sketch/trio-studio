import { autoEffort, autoModel, effortSuffix, withEffort } from '../../shared/models.ts'
import type { Agent, Effort, ModelInfo, ProviderId, QuotaState, StepKind, Weight } from '../../shared/types/domain.ts'
import { providerIds, providerNames, type Settings } from '../../shared/constants/settings.ts'

export interface Choice {
  action: 'run' | 'wait' | 'none'
  provider: ProviderId
  model: string | null
  effort: Effort
  left: number | null
  reason: string | null
  resetAt: number | null
}

export interface PolicyInput {
  agent: Agent
  /** Adımın işi; verilmezse uzmanın kendi işi. */
  kind?: StepKind
  /** Aynı uzmanın bu görevde kullandığı asistan: yarım iş gerekmedikçe el değiştirmez. */
  current?: ProviderId | null
  /** Aynı aşamadaki öbür adımların asistanları: iş ve görüşler dağılsın. */
  peers?: readonly ProviderId[]
  weight: Weight
  models: (id: ProviderId) => ModelInfo[]
  /** Kullanıcının bu mesaj için seçtiği asistan, model ve efor. */
  forced?: ProviderId | null
  model?: string | null
  effort?: Effort | null
  /** Ana asistanın varsayılan eforu istek ağırlığından ve kotadan bağımsızdır. */
  coordinator?: boolean
  quotas: QuotaState[]
  settings: Settings
  usable: (id: ProviderId) => boolean
  /** Denetlenen kodu yazan asistanlar; başkası varsa denetim ona gider. */
  authors?: readonly ProviderId[]
  /** Bu görevde kotası dolan veya hata veren asistanlar. */
  exclude?: ReadonlySet<ProviderId>
  needsImages?: boolean
  now?: number
}

/** Kotalar yakınken işin gideceği asistan. Ölçüme değil tercihe dayanır; kota farkı açılınca iş öbürüne kayar. */
const suits: Record<StepKind, ProviderId> = { chat: 'claude', plan: 'claude', research: 'claude', review: 'claude', code: 'codex', test: 'codex', design: 'antigravity', doc: 'antigravity' }
/** Antigravity Trio'da projeyi kendisi gezemez, yalnız verilen dosyaları görür. */
function handicap(id: ProviderId, kind: StepKind, weight: Weight, diff: boolean) {
  if (id !== 'antigravity') return 0
  if (kind === 'code' || kind === 'test') return weight === 'heavy' ? 60 : 35
  return !diff && ['plan', 'research', 'review'].includes(kind) ? 10 : 0
}

/** Antigravity'de Gemini ile Claude/GPT ayrı kota kullanır; modelin kendi grubuna bakılır. */
export function remaining(quota: QuotaState | undefined, model: string | null, now = Date.now()) {
  const group = quota?.provider === 'antigravity' ? (model && !/gemini/i.test(model) ? 'Claude ve GPT' : 'Gemini') : null
  const rows = (quota?.rows ?? []).filter(r => (!group || r.group === group) && (r.window === '5h' || r.window === 'week') && !r.label.includes('·'))
  // Sıfırlanma anı geçtiyse kayıt eskidir: dolu say, bir sonraki sorgu gerçeği getirir.
  const live = rows.map(r => ({ ...r, left: r.resetAt && r.resetAt <= now ? 100 : r.left }))
  if (!live.length) return { left: null, resetAt: null }
  const low = live.reduce((a, b) => (b.left < a.left ? b : a))
  return { left: low.left, resetAt: low.resetAt }
}

export function choose(input: PolicyInput): Choice {
  const { agent, weight, settings, quotas, exclude = new Set<ProviderId>(), now = Date.now() } = input
  const free = (id: ProviderId) => input.usable(id) && !(input.needsImages && id === 'antigravity') && !exclude.has(id) && remaining(quotas.find(q => q.provider === id), null, now).left !== 0
  const kind = input.kind ?? agent.kind
  // Sohbette elle seçilen model de ana asistanla aynı varsayılan eforu kullanır.
  const conversational = input.coordinator || kind === 'chat'
  const score = (id: ProviderId) => {
    if (!input.usable(id) || (input.needsImages && id === 'antigravity')) return -1000
    const { left } = remaining(quotas.find(q => q.provider === id), settings[`providers.${id}.${weight === 'heavy' ? 'model' : weight}`] || autoModel(id, weight, input.models(id)), now)
    return left === 0 ? -500 : (left ?? 50) + (suits[kind] === id ? 15 : 0) + (input.current === id ? 20 : 0) - (input.peers ?? []).filter(p => p === id).length * 25 - handicap(id, kind, weight, !!input.authors?.length)
  }
  // Asistanı seçilmemiş uzman en uygun olana gider: işe yatkınlık ve kalan kota birlikte tartılır.
  const order = agent.provider ? [agent.provider, agent.fallbackProvider, ...providerIds] : providerIds.map(id => ({ id, score: score(id) })).sort((a, b) => b.score - a.score).map(x => x.id)
  const other = input.authors?.length ? order.find((id): id is ProviderId => !!id && !input.authors!.includes(id) && free(id)) : undefined
  const first = input.forced ?? other ?? order[0]!
  const modelFor = (id: ProviderId) =>
    (id === first && input.model) || (id === agent.provider ? agent.model : id === agent.fallbackProvider ? agent.fallbackModel : null) || settings[`providers.${id}.${weight === 'heavy' ? 'model' : weight}`]
  const candidate = (id: ProviderId) => {
    const models = input.models(id)
    const chosen = modelFor(id)
    const model = chosen || autoModel(id, weight, models)
    const quota = remaining(quotas.find(q => q.provider === id), model, now)
    // Kota azalınca ağır olmayan iş düşük eforla sürer.
    const saving = !conversational && !input.effort && weight === 'medium' && quota.left !== null && quota.left <= settings['quota.normal']
    const effort = input.effort ?? (conversational ? 'medium' : saving ? 'low' : autoEffort[weight])
    // Antigravity'de seçilen model eforunu adında taşır; kullanıcı ayrıca efor seçmediyse o geçer.
    const own = id === 'antigravity' && chosen && !input.effort ? effortSuffix.exec(chosen)?.[1] as Effort | undefined : undefined
    return { id, saving: saving && !own, ...(id === 'antigravity' && !own ? withEffort(model, effort, models) : { model, effort: own ?? effort }), ...quota }
  }
  const usable = (id: ProviderId) => input.usable(id) && !(input.needsImages && id === 'antigravity')
  const others = settings['quota.switching'] ? order.filter((id, i, all): id is ProviderId => !!id && id !== first && !(other && input.authors!.includes(id)) && all.indexOf(id) === i) : []
  const main = candidate(first)
  const result = (c: ReturnType<typeof candidate>, action: Choice['action'], reason: string | null): Choice => ({
    action, provider: c.id, model: c.model, effort: c.effort, left: c.left, reason, resetAt: c.resetAt
  })
  const alternatives = others.filter(usable).map(candidate)
  const alive = alternatives.filter(c => !exclude.has(c.id) && c.left !== 0)
  const better = (min: number) => alive.find(c => c.left === null || c.left > min)

  if (!usable(first) || exclude.has(first)) {
    const why = input.needsImages && first === 'antigravity' ? 'görsel alamıyor' : !exclude.has(first) ? 'kurulu değil veya kapalı' : main.left === 0 ? 'kotası dolu' : 'yanıt veremedi'
    const next = better(settings['quota.protect']) ?? alive[0]
    if (next) return result(next, 'run', `${providerNames[first]} ${why}, ${providerNames[next.id]} ile sürüyor`)
    // Ana araç kapalıysa kotası dolan yedeğin yenilenme saatini koru.
    const fallback = !usable(first) && alternatives.every(c => c.left === 0) ? alternatives[0] : undefined
    if (fallback) return result(fallback, 'wait', `${providerNames[fallback.id]} kotası dolu`)
    return result(main, exclude.has(first) && main.left === 0 ? 'wait' : 'none', `${providerNames[first]} ${why}`)
  }
  if (main.left === 0) {
    const next = better(0)
    return next ? result(next, 'run', `${providerNames[first]} kotası dolu, ${providerNames[next.id]} ile sürüyor`) : result(main, 'wait', `${providerNames[first]} kotası dolu`)
  }
  if (main.left !== null && !input.forced && main.left <= settings['quota.economy'] && agent.priority !== 'high') {
    // %10 altında korunur, %10–20 arasında yalnızca daha rahat bir seçenek varsa değişir.
    const next = better(main.left <= settings['quota.protect'] ? settings['quota.protect'] : settings['quota.economy'])
    if (next) return result(next, 'run', `${providerNames[first]} kotası az (%${Math.round(main.left)}), ${providerNames[next.id]} seçildi`)
  }
  return result(main, 'run', main.saving ? `Kota %${Math.round(main.left!)}: düşük efor` : null)
}
