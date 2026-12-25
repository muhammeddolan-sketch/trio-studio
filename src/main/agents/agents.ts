import type { Agent, Team, TeamMember } from '../../shared/types/domain.ts'
import { fold } from '../../shared/text.ts'
import { newId, parse, type Db } from '../database/db.ts'
import type { Bus } from '../services/bus.ts'
import { defaultAgents, retiredTeams } from './defaults.ts'
import { suggestTeam, type TeamWish } from './suggest.ts'

export type AgentInput = Omit<Agent, 'id' | 'slug' | 'builtinKey' | 'sort'>
export type TeamInput = Pick<Team, 'name' | 'description' | 'members'>

export const slugify = (name: string) => fold(name).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'uzman'

export class Agents {
  readonly #db: Db
  readonly #bus: Bus

  constructor(db: Db, bus: Bus) {
    this.#db = db
    this.#bus = bus
    if (!this.#db.get('SELECT 1 FROM agents')) this.#seed()
    this.#retireTeams()
  }

  #row = (a: AgentInput) => ({
    name: a.name.trim(), icon: a.icon, color: a.color, description: a.description, provider: a.provider ?? '', model: a.model,
    fallback_provider: a.fallbackProvider, fallback_model: a.fallbackModel, kind: a.kind, instructions: a.instructions,
    can_write: Number(a.canWrite), priority: a.priority, enabled: Number(a.enabled), project_ids: a.projectIds ? JSON.stringify(a.projectIds) : null
  })
  #map = (r: any): Agent => ({
    id: r.id, slug: r.slug, name: r.name, icon: r.icon, color: r.color, description: r.description, provider: r.provider || null, model: r.model,
    fallbackProvider: r.fallback_provider, fallbackModel: r.fallback_model, kind: r.kind, instructions: r.instructions, canWrite: !!r.can_write,
    priority: r.priority, enabled: !!r.enabled, projectIds: parse<string[] | null>(r.project_ids, null), builtinKey: r.builtin_key, sort: r.sort
  })

  #seed() {
    this.#db.tx(() => {
      defaultAgents.forEach(({ key, slug, ...seed }, sort) => {
        const row = this.#row({ ...seed, provider: null, fallbackProvider: null, model: null, fallbackModel: null, priority: 'normal', enabled: true, projectIds: null })
        const existing = this.#db.get<{ id: string }>('SELECT id FROM agents WHERE builtin_key=?', key)
        if (existing) this.#db.update('agents', existing.id, { ...row, sort })
        else this.#db.insert('agents', { id: newId(), slug: this.#uniqueSlug(slug), ...row, builtin_key: key, sort })
      })
    })
  }

  /** Dokunulmamış hazır ekip kalkar, kullanıcının değiştirdiği onun ekibi olarak kalır. */
  #retireTeams() {
    const ready = this.teams().filter(t => t.builtinKey)
    if (!ready.length) return
    const keys = new Map(this.list().map(a => [a.id, a.builtinKey]))
    this.#db.tx(() => {
      for (const t of ready) {
        const old = retiredTeams.find(x => x.key === t.builtinKey)
        const same = old && old.name === t.name && old.description === t.description
          && JSON.stringify(old.members) === JSON.stringify(t.members.map(m => [keys.get(m.agentId), m.kind, m.stage, ...(m.enabled ? [] : [false])]))
        if (same) this.#db.run('DELETE FROM teams WHERE id=?', t.id)
        else this.#db.update('teams', t.id, { builtin_key: null })
      }
    })
  }

  #uniqueSlug(base: string) {
    let slug = base
    for (let i = 2; this.#db.get('SELECT 1 FROM agents WHERE slug=?', slug); i++) slug = `${base}-${i}`
    return slug
  }
  #changed() { this.#bus.emit({ type: 'agents' }) }

  list() { return this.#db.all<any>('SELECT * FROM agents ORDER BY sort, name').map(this.#map) }
  get(id: string) {
    const row = this.#db.get<any>('SELECT * FROM agents WHERE id=?', id)
    if (!row) throw new Error('Uzman bulunamadı.')
    return this.#map(row)
  }
  /** Projede kullanılabilen uzmanlar. */
  available(projectId: string) { return this.list().filter(a => a.enabled && (!a.projectIds || a.projectIds.includes(projectId))) }

  create(input: AgentInput) {
    if (!input.name.trim()) throw new Error('Uzman adı boş olamaz.')
    const id = newId()
    const sort = (this.#db.get<{ m: number }>('SELECT max(sort) m FROM agents')?.m ?? 0) + 1
    this.#db.insert('agents', { id, slug: this.#uniqueSlug(slugify(input.name)), ...this.#row(input), sort })
    this.#changed()
    return this.get(id)
  }
  update(id: string, patch: Partial<AgentInput>) {
    const next = { ...this.get(id), ...patch }
    if (!next.name.trim()) throw new Error('Uzman adı boş olamaz.')
    this.#db.update('agents', id, this.#row(next))
    this.#changed()
    return this.get(id)
  }
  duplicate(id: string) {
    const { id: _, slug: __, builtinKey: ___, sort: ____, ...rest } = this.get(id)
    return this.create({ ...rest, name: `${rest.name} (kopya)` })
  }
  remove(id: string) {
    const agent = this.get(id)
    if (agent.builtinKey === 'chat') throw new Error('Sohbet Asistanı silinemez, düzenlenebilir.')
    this.#db.run('DELETE FROM agents WHERE id=?', id)
    this.#changed()
  }

  teams(): Team[] {
    const members = this.#db.all<any>('SELECT * FROM team_members ORDER BY team_id, position')
    return this.#db.all<any>('SELECT * FROM teams ORDER BY sort, name').map(t => ({
      id: t.id, name: t.name, description: t.description, builtinKey: t.builtin_key, sort: t.sort,
      members: members.filter(m => m.team_id === t.id).map(m => ({ agentId: m.agent_id, kind: m.kind, stage: m.stage, enabled: !!m.enabled }))
    }))
  }
  team(id: string) {
    const team = this.teams().find(t => t.id === id)
    if (!team) throw new Error('Ekip bulunamadı.')
    return team
  }
  #members(teamId: string, members: TeamMember[]) {
    this.#db.run('DELETE FROM team_members WHERE team_id=?', teamId)
    members.forEach((m, position) => this.#db.insert('team_members', {
      team_id: teamId, agent_id: m.agentId, position, kind: m.kind, stage: m.stage, enabled: Number(m.enabled)
    }))
  }
  saveTeam(id: string | null, input: TeamInput) {
    if (!input.name.trim()) throw new Error('Ekip adı boş olamaz.')
    if (!input.members.some(m => m.enabled)) throw new Error('Ekipte en az bir etkin üye olmalı.')
    const teamId = id ?? newId()
    this.#db.tx(() => {
      const row = { name: input.name.trim(), description: input.description }
      if (id) this.#db.update('teams', this.team(id).id, row)
      else this.#db.insert('teams', { id: teamId, ...row, sort: (this.#db.get<{ m: number }>('SELECT max(sort) m FROM teams')?.m ?? 0) + 1 })
      this.#members(teamId, [...input.members].sort((a, b) => a.stage - b.stage))
    })
    this.#changed()
    return this.team(teamId)
  }
  suggestTeam(project: { id: string; name: string }, files: string[], wish: TeamWish) {
    const used = this.#db.all<{ agent_id: string; n: number }>("SELECT s.agent_id, count(*) n FROM task_steps s JOIN tasks t ON t.id=s.task_id WHERE t.project_id=? AND s.status='succeeded' GROUP BY 1", project.id)
    return suggestTeam({ ...wish, project: project.name, files, agents: this.available(project.id), used: new Map(used.map(r => [r.agent_id, r.n])) })
  }
  removeTeam(id: string) {
    this.#db.run('DELETE FROM teams WHERE id=?', this.team(id).id)
    this.#changed()
  }

  /** Hazır uzmanları ilk haline getirir; kullanıcının ekledikleri kalır. */
  reset() {
    this.#seed()
    this.#changed()
  }
}
