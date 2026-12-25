import type { Agent, ProviderId, Route, RouteStep, StepKind, Team } from '../../shared/types/domain.ts'
import { providerIds } from '../../shared/constants/settings.ts'
import { fold, stem, words } from '../../shared/text.ts'

export const commands = ['plan', 'fix', 'review', 'test', 'design', 'memory', 'undo', 'summary', 'clear'] as const
export type SlashCommand = (typeof commands)[number]

export interface Parsed {
  command: SlashCommand | null
  /** Mesajın başında "/ad" ile seçilen skill. Yerleşik komut aynı adı taşıyorsa komut geçer. */
  skill: string | null
  /** Komut, skill ve anmalar çıkarılmış istek. */
  text: string
  providers: ProviderId[]
  agents: Agent[]
  team: boolean
}

export function parseInput(raw: string, agents: Agent[], skills: string[] = []): Parsed {
  let text = raw.trim()
  const name = text.match(/^\/([\w.:-]+)(?=\s|$)/)?.[1]
  const command = commands.find(c => c === name) ?? null
  const skill = command ? null : skills.find(s => s === name) ?? null
  if (command ?? skill) text = text.slice(name!.length + 1).trim() || (skill ? `${skill} skill'ini bu projede uygula.` : '')
  const parsed: Parsed = { command, skill, text, providers: [], agents: [], team: false }
  parsed.text = text.replace(/(^|\s)@([\p{L}\p{N}-]+)/gu, (all, space: string, handle: string) => {
    const key = fold(handle)
    const provider = providerIds.find(p => p === key)
    const agent = agents.find(a => a.slug === key)
    if (provider) parsed.providers.push(provider)
    else if (key === 'ekip') parsed.team = true
    else if (agent) parsed.agents.push(agent)
    else return all
    return space
  }).replace(/ {2,}/g, ' ').trim()
  return parsed
}

const rx = {
  readOnly: /\b(kod yazma|dosya yazma|(sadece|yalnizca) (incele|anlat|oner|bak|acikla))\b|\b(dosya|dosyayi|dosyaya|dosyalari|dosyalara|kod|kodu|koda|kodlari|kodlara|projeyi|projeye|hicbir)( [\p{L}']+){0,2} (degistirme|dokunma)\b/u,
  /** "Başka bir şeyi değiştirme" isteğin sınırıdır; isteği soruya çevirmez. */
  limit: /\b(baska|diger|obur|oteki|kalan\p{L}*|gerisi\p{L}*|disinda|haric\p{L}*)\b[^.,;:\n]*\b(degistirme|dokunma)\b/gu,
  polite: /\b\p{L}+[aeiu]r mi(sin|siniz|yiz)\b/u,
  question: /\b(nasil|nedir|neden|nicin|niye|hangi|nerede|nereye|kim|kac|ne zaman|ne ise|ne yap\p{L}*|acikla\p{L}*|anlat\p{L}*|ozetle\p{L}*|farki? ne|what|why|how|where|which|explain)\b|\bm[iu](dir|yim)?\s*\?|\?\s*$/u,
  change: /\b(duzelt|degistir|ekle|olustur|kaldir|guncelle|uygula|gelistir|iyilestir|refactor|refaktor|donustur|yenile|implement|entegre|ayarla(?!r)|hizala|buyut|kucult|temizle|sadelestir|hizlandir|tamamla|fix|add|change|create|update|remove|rename|build|write|convert|replace|move)\p{L}*|\b(yaz|yap|sil|tasi|kur|bagla|cevir|cikar|koy)(sana|in|iver|alim)?\b/u,
  /** Emir kipinde biten istek: "… ekle.", "… yap ve". "Ekle düğmesi", "ekleme sayfası" ve "ekleme yapma" emir değildir. */
  order: /\b(duzelt|degistir|ekle|olustur|kaldir|guncelle|uygula|gelistir|iyilestir|donustur|yenile|ayarla|hizala|buyut|kucult|temizle|sadelestir|hizlandir|tamamla|yaz|yap|sil|tasi|kur|bagla|cevir|cikar|koy)(in|yin|iver|sana|alim|elim|yelim)?(?=\s*([,.;:!)]|$|ve\b|sonra\b|lutfen\b))|^(please )?(fix|add|change|create|update|remove|rename|build|write|convert|replace|move|implement|refactor)\b/u,
  plan: /\b(plan\p{L}*|yol haritasi|adimlara bol\p{L}*|mimari\p{L}*|roadmap)\b/u,
  design: /\b(tasarla|tasarim\p{L}*|redesign|ui oneri\p{L}*|ux)\b/u,
  review: /\b(incele\p{L}*|denetle\p{L}*|gozden gecir\p{L}*|kontrol et\p{L}*|(hata\p{L}*|bug\p{L}*)( var mi)? bul\p{L}*|review|audit)\b/u,
  test: /\b(test\p{L}*|birim test\p{L}*|senaryo\p{L}*)\b/u,
  docs: /\b(dokumantasyon\p{L}*|belgele\p{L}*|readme|kilavuz\p{L}*|docs?)\b/u,
  research: /\b(arastir\p{L}*|karsilastir\p{L}*|secenekleri)\b/u,
  performance: /\b(performans\p{L}*|yavas\p{L}*|hizlandir\p{L}*|optimiz\p{L}*|bellek sizinti\p{L}*|donuyor|kasiyor)\b/u,
  security: /\b(guvenlik\p{L}*|zafiyet\p{L}*|xss|csrf|injection|acik(lar)?ini)\b/u,
  frontend: /\b(buton\p{L}*|dugme\p{L}*|reng\p{L}*|renk\p{L}*|css|stil\p{L}*|ekran\p{L}*|sayfa\p{L}*|bilesen\p{L}*|menu\p{L}*|animasyon\p{L}*|ikon\p{L}*|simge\p{L}*|arayuz\p{L}*|form\p{L}*|panel\p{L}*|basli[kg]\p{L}*|yazi tipi|font\p{L}*|modal|header|footer|navbar|tema\p{L}*|responsive|html|react|vue|svelte)\b/u,
  backend: /\b(api|sunucu\p{L}*|veritaban\p{L}*|sql|endpoint\p{L}*|server|backend|migration|goc\p{L}*|kuyruk\p{L}*|cron|webhook\p{L}*|yetki\p{L}*|auth|oturum\p{L}*|token\p{L}*|servis\p{L}*|script\p{L}*)\b/u,
  project: /\b(proje\p{L}*|kod\p{L}*|dosya\p{L}*|fonksiyon\p{L}*|sinif\p{L}*|modul\p{L}*|hata\p{L}*|bug|uygulama\p{L}*|repo\p{L}*|klasor\p{L}*|degisken\p{L}*|import\p{L}*|commit\p{L}*)\b|\b[\w-]+\.(js|ts|tsx|jsx|css|html|py|go|rs|json|md|mjs|vue|java|cs|sql)\b/u,
  /** Yalnız selamlaşma ve onay sözcükleri. Bunun dışındaki her istek projeyi okuyabilir: tanınmayan istek araçsız kalmaz. */
  smallTalk: /^([^\p{L}\p{N}]|\b(selam\p{L}*|merhaba\p{L}*|hey|hi|hello|gunaydin|iyi (gunler|aksamlar|geceler|calismalar)|nasilsin\p{L}*|nasil gidiyor|naber|ne haber|tesekkur\p{L}*( ederim)?|sag ?ol|eyvallah|thanks|thank you|tamam|ok|okay|peki|super|harika|gorusuruz)\b)*$/u,
  complete: /\b(bastan sona|sifirdan|uctan uca|tam kapsamli|komple|eksiksiz|yeni bir (uygulama|proje|site|oyun|sistem)\p{L}*)\b/u,
  product: /\b(uygulama\p{L}*|proje\p{L}*|site\p{L}*|oyun\p{L}*|sistem\p{L}*|platform\p{L}*|app)\b/u
}

const commandIntent: Partial<Record<SlashCommand, StepKind>> = { plan: 'plan', fix: 'code', review: 'review', test: 'test', design: 'design', summary: 'chat' }
const intentAgent: Record<StepKind, string> = { chat: 'chat', plan: 'manager', design: 'design', code: 'backend', review: 'review', test: 'test', doc: 'docs', research: 'architect' }
export const intentNames: Record<StepKind, string> = {
  chat: 'Sohbet', plan: 'Planlama', design: 'Tasarım önerisi', code: 'Geliştirme', review: 'İnceleme', test: 'Test', doc: 'Dokümantasyon', research: 'Araştırma'
}

/** Türkçe istekte bağlantının kendi adı geçmeyebilir. */
const spoken: Record<string, RegExp> = { gmail: /\b(mail|e-?posta)/, calendar: /\btakvim/ }
/** İstekte adı geçen hesap bağlantısı: "Gmail'e", "slacke", "Drive'dan", "takvimime". */
function mentioned(t: string, connectors: string[]) {
  const said = (t.match(/[a-z0-9]+/g) ?? []).map(stem)
  return connectors.find(name => {
    const key = fold(name).replace(/^(google( cloud)?|claude) /, '').split(' ')[0]!
    return said.includes(stem(key)) || spoken[key]?.test(t)
  })
}

export interface RouteOptions {
  agents: Agent[]
  teams: Team[]
  teamId?: string | null
  agentId?: string | null
  lastDeveloper?: () => string | undefined
  hasFiles?: boolean
  skills?: string[]
  /** Claude hesabından açılmış bağlantılar; bunları başka asistan çağıramaz. */
  connectors?: string[]
}

export interface RouteResult {
  parsed: Parsed
  route: Route
}

/** Kural tabanlıdır; hiçbir model çağrısı harcamaz. Kullanıcı göndermeden önce sonucu görür ve değiştirebilir. */
export function routeMessage(raw: string, options: RouteOptions): RouteResult {
  const parsed = parseInput(raw, options.agents, options.skills)
  const t = fold(parsed.text)
  const resume = !parsed.command && !parsed.agents.length && !parsed.team && !options.agentId && !options.teamId
    && /^(?:(?:tamam|onayliyorum),?\s+)?devam\s+et[.!]*$/.test(t.trim())
  const previousId = resume ? options.lastDeveloper?.() : undefined
  const previous = previousId && options.agents.find(a => a.id === previousId && a.canWrite && a.enabled)
  const polite = rx.polite.test(t)
  const limited = t.replace(rx.limit, ' ')
  const rest = limited.replace(/\b(degistirme|dokunma)\b/g, ' ')
  const readOnly = rx.readOnly.test(limited) || (rest !== limited && !rx.change.test(rest))
  // Soru sözcüğü yalnız kendi cümlesini soruya çevirir: "… uygulaması yap. README'ye nasıl açılacağını yaz." bir geliştirme işidir.
  const order = rest.split(/(?<=[.!?])\s+|\n+/).find(s => rx.order.test(s) && (!rx.question.test(s) || rx.docs.test(s)))
  const asks = rx.question.test(t) && !polite && !order
  const wantsChange = !readOnly && !asks && (rx.change.test(rest) || polite)
  const inProject = options.hasFiles || rx.project.test(t) || rx.frontend.test(t) || rx.backend.test(t)

  // İşin türünü ilk emir cümlesi belirler; sonrakiler ("testini de yaz", "mimariyi bozma") onun ayrıntısıdır.
  const main = order ?? t
  let intent: StepKind
  let special: string | null = null
  if (previous) intent = 'code'
  else if (parsed.command) intent = commandIntent[parsed.command] ?? 'chat'
  else if (rx.performance.test(t) && (inProject || wantsChange || rx.review.test(t))) {
    intent = wantsChange && !rx.review.test(t) ? 'code' : 'review'
    special = 'performance'
  } else if (rx.security.test(t) && (rx.review.test(t) || !wantsChange) && !asks) { intent = 'review'; special = 'security' }
  else if (rx.review.test(main) && !/\b(duzelt|uygula)/.test(t)) intent = 'review'
  else if (rx.docs.test(main) && wantsChange) intent = 'doc'
  else if (rx.test.test(main) && wantsChange && /\btest\p{L}*\b[^.]*\b(yaz|ekle|olustur)/u.test(main)) intent = 'test'
  else if (rx.design.test(t) && !rx.change.test(t.replace(rx.design, ''))) intent = 'design'
  else if (rx.plan.test(main) && !asks && !/\b(uygula|gelistir|yaz)\b/.test(main.replace(rx.plan, ''))) intent = 'plan'
  else if (wantsChange) intent = 'code'
  else if (rx.research.test(t)) intent = 'research'
  else intent = inProject && (asks || readOnly || words(t).length > 3) ? 'research' : 'chat'

  const bullets = parsed.text.split('\n').filter(l => /^\s*([-*•]|\d+[.)])\s/.test(l)).length
  const complete = rx.complete.test(t) && rx.product.test(t)
  const complexity: Route['complexity'] = complete || parsed.text.length > 2500 || bullets > 7 ? 'complex'
    : intent === 'chat' || (parsed.text.length < 140 && bullets === 0) ? 'simple' : 'normal'

  const byKey = (key: string) => options.agents.find(a => a.builtinKey === key)
  const byKind = (kind: StepKind) => byKey(intentAgent[kind]) ?? options.agents.find(a => a.kind === kind)
  const fallback = byKey('chat') ?? options.agents[0]
  if (!fallback) throw new Error('Bu projede etkin uzman yok. Ayarlardan bir uzmanı etkinleştir.')
  const developer = () => {
    if (previous) return previous
    if (special) return byKey(special)
    const front = rx.frontend.test(t)
    const back = rx.backend.test(t)
    return (front && !back ? byKey('frontend') : byKey('backend') ?? byKey('frontend')) ?? options.agents.find(a => a.kind === 'code')
  }
  const expert = (special ? byKey(special) : intent === 'code' ? developer() : byKind(intent)) ?? fallback

  const base = { intent, complexity, project: intent !== 'chat' || (!parsed.command && !rx.smallTalk.test(t)) }
  const linked = mentioned(t, options.connectors ?? [])
  const done = (route: Omit<Route, 'intent' | 'complexity' | 'project' | 'write'> & Partial<Route>): RouteResult => {
    const merged = { ...base, write: false, ...route }
    const [only, more] = merged.steps
    if (linked && only && !more && !only.provider) merged.steps = [{ ...only, provider: 'claude', note: `${linked} yalnız Claude'da bağlı` }]
    const write = !readOnly && merged.steps.some(s => writes(s, options.agents))
    return { parsed, route: { ...merged, write, project: merged.project || merged.steps.some(s => s.kind !== 'chat') } }
  }
  const team = options.teamId ? options.teams.find(x => x.id === options.teamId)
    : parsed.team || (complete && intent === 'code' && !parsed.providers.length) ? options.teams.find(x => x.builtinKey === (complete ? 'full' : 'standard')) : undefined

  if (parsed.agents.length) {
    return done({
      teamId: null, reason: 'Seçtiğin uzman',
      steps: parsed.agents.map((a, i) => ({ agentId: a.id, kind: a.kind === 'chat' ? intent : intent === 'code' && a.canWrite ? 'code' : a.kind, stage: i + 1, provider: parsed.providers[i] ?? null }))
    })
  }
  if (options.agentId) {
    const agent = options.agents.find(a => a.id === options.agentId)
    if (agent) return done({ teamId: null, reason: 'Seçtiğin uzman', steps: [{ agentId: agent.id, kind: intent === 'code' && agent.canWrite ? 'code' : agent.kind, stage: 1, provider: parsed.providers[0] ?? null }] })
  }
  if (team) {
    const steps = team.members.filter(m => m.enabled && options.agents.some(a => a.id === m.agentId)).map((m): RouteStep => {
      const swap = m.kind === 'code' && ['standard', 'quick', 'bugfix', 'refactor'].includes(team.builtinKey ?? '') ? developer() : undefined
      return { agentId: swap?.id ?? m.agentId, kind: m.kind, stage: m.stage }
    })
    if (steps.length) return done({ teamId: team.id, reason: options.teamId ? `${team.name} ekibi seçili` : `${team.name} ekibi`, steps, project: true })
  }
  if (parsed.providers.length > 1) {
    // Aynı dosyaya iki yazar girmesin: ilki yapar, diğeri denetler. Soru ise ikisi de ayrı yanıtlar.
    return done({
      teamId: null, reason: 'Seçtiğin asistanlar',
      steps: parsed.providers.map((provider, i) => intent === 'code' && i > 0
        ? { agentId: (byKind('review') ?? expert).id, kind: 'review' as const, stage: i + 1, provider }
        : { agentId: expert.id, kind: intent, stage: 1, provider })
    })
  }
  return done({
    teamId: null, reason: parsed.providers.length ? 'Seçtiğin asistan' : intentNames[intent],
    steps: [{ agentId: expert.id, kind: intent, stage: 1, provider: parsed.providers[0] ?? null }]
  })
}

/** Uzmanın yazma yetkisi yoksa adım türü ne olursa olsun dosya değiştiremez. */
/** Dosya yazabilen adım türleri. */
export const writing: StepKind[] = ['code', 'test', 'doc']
export function writes(step: RouteStep, agents: Agent[]) {
  return writing.includes(step.kind) && !!agents.find(a => a.id === step.agentId)?.canWrite
}
