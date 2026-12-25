import { autoEffort, autoModel, effortSuffix, withEffort } from '../../shared/models.ts'
import type { Agent, Effort, ModelInfo, ProviderId, QuotaState, Weight } from '../../shared/types/domain.ts'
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
  weight: Weight
  models: (id: ProviderId) => ModelInfo[]
  /** Kullanıcının bu mesaj için seçtiği asistan, model ve efor. */
  forced?: ProviderId | null
  model?: string | null
  effort?: Effort | null
  quotas: QuotaState[]
  settings: Settings
  usable: (id: ProviderId) => boolean
  /** Bu görevde kotası dolan veya hata veren asistanlar. */
  exclude?: ReadonlySet<ProviderId>
  needsImages?: boolean
  now?: number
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
  const first = input.forced ?? agent.provider
  const modelFor = (id: ProviderId) =>
    (id === first && input.model) || (id === agent.provider ? agent.model : id === agent.fallbackProvider ? agent.fallbackModel : null) || settings[`providers.${id}.${weight === 'heavy' ? 'model' : weight}`]
  const candidate = (id: ProviderId) => {
    const models = input.models(id)
    const chosen = modelFor(id)
    const model = chosen || autoModel(id, weight, models)
    const quota = remaining(quotas.find(q => q.provider === id), model, now)
    // Kota azalınca ağır olmayan iş düşük eforla sürer.
    const saving = !input.effort && weight === 'medium' && quota.left !== null && quota.left <= settings['quota.normal']
    const effort = input.effort ?? (saving ? 'low' : autoEffort[weight])
    // Antigravity'de seçilen model eforunu adında taşır; kullanıcı ayrıca efor seçmediyse o geçer.
    const own = id === 'antigravity' && chosen && !input.effort ? effortSuffix.exec(chosen)?.[1] as Effort | undefined : undefined
    return { id, saving: saving && !own, ...(id === 'antigravity' && !own ? withEffort(model, effort, models) : { model, effort: own ?? effort }), ...quota }
  }
  const usable = (id: ProviderId) => input.usable(id) && !(input.needsImages && id === 'antigravity')
  const others = settings['quota.switching'] ? [agent.provider, agent.fallbackProvider, ...providerIds].filter((id, i, all): id is ProviderId => !!id && id !== first && all.indexOf(id) === i) : []
  const main = candidate(first)
  const result = (c: ReturnType<typeof candidate>, action: Choice['action'], reason: string | null): Choice => ({
    action, provider: c.id, model: c.model, effort: c.effort, left: c.left, reason, resetAt: c.resetAt
  })
  const alive = others.filter(id => usable(id) && !exclude.has(id)).map(candidate).filter(c => c.left !== 0)
  const better = (min: number) => alive.find(c => c.left === null || c.left > min)

  if (!usable(first) || exclude.has(first)) {
    const why = input.needsImages && first === 'antigravity' ? 'görsel alamıyor' : !exclude.has(first) ? 'kurulu değil veya kapalı' : main.left === 0 ? 'kotası dolu' : 'yanıt veremedi'
    const next = better(settings['quota.protect']) ?? alive[0]
    return next ? result(next, 'run', `${providerNames[first]} ${why}, ${providerNames[next.id]} ile sürüyor`)
      : result(main, exclude.has(first) && main.left === 0 ? 'wait' : 'none', `${providerNames[first]} ${why}`)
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
