import type { Agent, StepKind, TeamMember } from '../../shared/types/domain.ts'
import type { TeamInput } from './agents.ts'

export interface TeamWish { pace: 'fast' | 'solid'; focus: 'code' | 'design' }

const webFile = /\.(tsx|jsx|css|scss|sass|less|html?|vue|svelte|astro)$/i
const serverFile = /\.(py|go|rs|java|cs|php|rb|sql|kts?)$|(^|\/)(server|api|backend)\/.*\.[mc]?[jt]s$/i

/** Kurallarla ekip önerir, kota harcamaz. `used`: uzmanın bu projede başarıyla bitirdiği adım sayısı. */
export function suggestTeam(input: TeamWish & { project: string; agents: Agent[]; files: string[]; used: Map<string, number> }): TeamInput {
  const { agents, files, used, pace, focus } = input
  const byKey = (key: string) => agents.find(a => a.builtinKey === key)
  const often = (list: Agent[]) => list.filter(a => (used.get(a.id) ?? 0) >= 3).sort((a, b) => used.get(b.id)! - used.get(a.id)!)[0]
  const web = files.filter(f => webFile.test(f)).length
  const server = files.filter(f => serverFile.test(f)).length
  const coders = agents.filter(a => a.kind === 'code' && a.canWrite)
  const habit = often(coders)
  const main = (focus === 'design' ? byKey('frontend') : habit ?? byKey(web > server ? 'frontend' : 'backend')) ?? coders[0]
  const developers = pace === 'solid' && focus === 'code' && web && server ? [byKey('backend') ?? main, byKey('frontend') ?? main] : [main]
  const stages: [Agent | undefined, StepKind][][] = [
    focus === 'design' ? [[byKey('design'), 'design']] : pace === 'solid' ? [[byKey('manager'), 'plan']] : [],
    // Aynı dosyaya iki yazar girmesin: geliştiriciler sırayla çalışır.
    ...[...new Set(developers)].map(a => [[a, 'code']] as [Agent | undefined, StepKind][]),
    [[byKey('review'), 'review'], ...(pace === 'solid' ? [[byKey('test'), 'test'] as [Agent | undefined, StepKind]] : [])],
    [[often(agents.filter(a => a.kind === 'doc')), 'doc']]
  ]
  const members = stages.map(s => s.filter(([a]) => a)).filter(s => s.length)
    .flatMap((s, i) => s.map(([a, kind]): TeamMember => ({ agentId: a!.id, kind, stage: i + 1, enabled: true })))
  const kind = web && server ? 'Arayüz ve sunucu projesi' : web ? 'Arayüz projesi' : server ? 'Sunucu projesi' : 'Genel proje'
  return {
    name: `${input.project.slice(0, 50)} ekibi`, members,
    description: [kind, pace === 'fast' ? 'hız öncelikli' : 'sağlamlık öncelikli', habit && focus === 'code' ? `en çok ${habit.name} çalışmış` : ''].filter(Boolean).join(', ')
  }
}
