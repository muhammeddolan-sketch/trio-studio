import type { StepKind, TaskStep } from './types/domain.ts'

export interface PlanItem { text: string; state: 'done' | 'now' | 'todo' }

const list = /```trio-liste[^\n]*\n([\s\S]*?)(?:```|$)/g
const mark = /^[ \t>*_]*TRIO-ADIM[ \t]*:[ \t]*[*_]*[ \t]*(\d+|B[İIiı]TT[İIiı])[^\n]*$/gim

/** Asistanın iş listesi ve ilerleme işaretleri. Yeni liste, bitmemiş maddelerin yerine geçer; numaralar son listeye göredir. */
export function readPlan(texts: string[]) {
  let done: PlanItem[] = []
  let items: PlanItem[] = []
  const found = texts.flatMap(text => [...text.matchAll(list), ...text.matchAll(mark)].sort((a, b) => a.index - b.index))
  for (const m of found) {
    if (m[0].startsWith('```')) {
      done = [...done, ...items.filter(i => i.state === 'done')]
      items = m[1]!.split('\n').map(l => l.match(/^\s*(?:[-*•]|\d+[.)])\s+(?:\[.?\]\s*)?(.+?)\s*$/)?.[1]).filter(t => t !== undefined).slice(0, 12).map(text => ({ text: text.slice(0, 160), state: 'todo' }))
    } else {
      const at = /^\d/.test(m[1]!) ? Number(m[1]) - 1 : items.length
      if (at > items.length || at < 0) continue
      items = items.map((item, i) => ({ ...item, state: i < at ? 'done' : i === at ? 'now' : 'todo' }))
    }
  }
  return { items: [...done, ...items], current: items }
}

/** Kullanıcıya gösterilen metinde liste ve işaretler yer almaz. Yazılmakta olan son satır da gizlenir. */
export const stripPlan = (text: string) => text.replace(list, '').replace(mark, '').replace(/(^|\n)[ \t]*(```trio-l[a-z]*|TRIO-ADIM[^\n]*)$/, '$1').replace(/\n{3,}/g, '\n\n').trim()

/** Aynı uzmanın art arda adımları tek iştir: komuttan sonra devam eden tur yeni bir iş sayılmaz. */
export function groupSteps<T extends Pick<TaskStep, 'agentId' | 'kind' | 'stage'>>(steps: T[]) {
  const groups: { kind: StepKind; steps: T[] }[] = []
  for (const step of steps) {
    const last = groups.at(-1)
    const before = last?.steps.at(-1)
    if (last && before!.agentId === step.agentId && last.kind === step.kind && before!.stage !== step.stage) last.steps.push(step)
    else groups.push({ kind: step.kind, steps: [step] })
  }
  return groups
}
