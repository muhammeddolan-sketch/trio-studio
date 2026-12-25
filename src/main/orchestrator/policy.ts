import type { Agent, ProviderId, QuotaState, Route } from '../../shared/types/domain.ts'
import { providerIds, providerNames, type Settings } from '../../shared/constants/settings.ts'

export interface Choice {
  action: 'run' | 'wait' | 'none'
  provider: ProviderId
  model: string | null
  left: number | null
  reason: string | null
  resetAt: number | null
}

export interface PolicyInput {
  agent: Agent
  complexity: Route['complexity']
  /** Kullanıcının bu mesaj için seçtiği asistan ve model. */
  forced?: ProviderId | null
  model?: string | null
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
  const { agent, settings, quotas, exclude = new Set<ProviderId>(), now = Date.now() } = input
  const first = input.forced ?? agent.provider
  const modelFor = (id: ProviderId) =>
    (id === first && input.model) || (id === agent.provider ? agent.model : id === agent.fallbackProvider ? agent.fallbackModel : null) || settings[`providers.${id}.model`]
  const candidate = (id: ProviderId) => {
    const model = modelFor(id)
    return { id, model, ...remaining(quotas.find(q => q.provider === id), model, now) }
  }
  const usable = (id: ProviderId) => input.usable(id) && !(input.needsImages && id === 'antigravity')
  const others = settings['quota.switching'] ? [agent.provider, agent.fallbackProvider, ...providerIds].filter((id, i, all): id is ProviderId => !!id && id !== first && all.indexOf(id) === i) : []
  const main = candidate(first)
  const result = (c: ReturnType<typeof candidate>, action: Choice['action'], reason: string | null): Choice => ({
    action, provider: c.id, model: c.model, left: c.left, reason, resetAt: c.resetAt
  })
  const economic = (c: ReturnType<typeof candidate>) => {
    const cheap = settings[`providers.${c.id}.economy`]
    const low = c.left !== null && c.left <= settings['quota.normal']
    return low && cheap && !input.model && input.complexity !== 'complex' ? { ...c, model: cheap } : c
  }
  const alive = others.filter(id => usable(id) && !exclude.has(id)).map(candidate).filter(c => c.left !== 0)
  const better = (min: number) => alive.find(c => c.left === null || c.left > min)

  if (!usable(first) || exclude.has(first)) {
    const why = input.needsImages && first === 'antigravity' ? 'görsel alamıyor' : !exclude.has(first) ? 'kurulu değil veya kapalı' : main.left === 0 ? 'kotası dolu' : 'yanıt veremedi'
    const next = better(settings['quota.protect']) ?? alive[0]
    return next ? result(economic(next), 'run', `${providerNames[first]} ${why}, ${providerNames[next.id]} ile sürüyor`)
      : result(main, exclude.has(first) && main.left === 0 ? 'wait' : 'none', `${providerNames[first]} ${why}`)
  }
  if (main.left === 0) {
    const next = better(0)
    return next ? result(economic(next), 'run', `${providerNames[first]} kotası dolu, ${providerNames[next.id]} ile sürüyor`) : result(main, 'wait', `${providerNames[first]} kotası dolu`)
  }
  if (main.left !== null && !input.forced && main.left <= settings['quota.economy'] && agent.priority !== 'high') {
    // %10 altında korunur, %10–20 arasında yalnızca daha rahat bir seçenek varsa değişir.
    const next = better(main.left <= settings['quota.protect'] ? settings['quota.protect'] : settings['quota.economy'])
    if (next) return result(economic(next), 'run', `${providerNames[first]} kotası az (%${Math.round(main.left)}), ${providerNames[next.id]} seçildi`)
  }
  const cheap = economic(main)
  return result(cheap, 'run', cheap.model !== main.model ? `Kota %${Math.round(main.left!)}: ekonomik model` : null)
}
