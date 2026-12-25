import type { Effort, ModelInfo, ProviderId, Weight } from './types/domain.ts'

export const efforts = ['low', 'medium', 'high', 'xhigh'] as const satisfies readonly Effort[]
export const effortNames: Record<Effort, string> = { low: 'Düşük', medium: 'Orta', high: 'Yüksek', xhigh: 'Çok yüksek' }
export const autoEffort: Record<Weight, Effort> = { light: 'low', medium: 'medium', heavy: 'high' }

/** Ağırlığa uyan model ailesi. Boş olan, aracın kendi ayarındaki modeldir: kullanıcının orada seçtiği geçer. */
const families: Record<ProviderId, Record<Weight, RegExp | null>> = {
  claude: { light: /^haiku/, medium: /^sonnet/, heavy: null },
  codex: { light: /luna/, medium: /-sol$/, heavy: null },
  antigravity: { light: /^gemini-\d+-hydrogen/, medium: /^gemini-\d+-neon/, heavy: /^gemini-\d+-carbon/ }
}
/** Araçlar yeni modeli üstte listeler. Listede olmayan model seçilmez. */
export const autoModel = (provider: ProviderId, weight: Weight, models: ModelInfo[]) => {
  const family = families[provider][weight]
  return (family && models.find(m => family.test(m.id))?.id) ?? null
}

/** Antigravity eforu model adının sonunda taşır: "gemini-4-neon-high". */
export const effortSuffix = /-(low|medium|high|xhigh)$/
export function withEffort(model: string | null, effort: Effort, models: ModelInfo[]): { model: string | null; effort: Effort } {
  if (!model || !effortSuffix.test(model)) return { model, effort }
  const base = model.replace(effortSuffix, '')
  const fits = [effort, ...efforts.slice(0, efforts.indexOf(effort)).reverse()].find(e => models.some(m => m.id === `${base}-${e}`))
  return fits ? { model: `${base}-${fits}`, effort: fits } : { model, effort: effortSuffix.exec(model)![1] as Effort }
}
