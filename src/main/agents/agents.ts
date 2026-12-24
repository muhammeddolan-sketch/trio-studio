import type { Agent, Team, TeamMember } from '../../shared/types/domain.ts'
import { fold } from '../../shared/text.ts'
import { newId, parse, type Db } from '../database/db.ts'
import type { Bus } from '../services/bus.ts'
import { defaultAgents, defaultTeams } from './defaults.ts'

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
  }

  #row = (a: AgentInput) => ({
    name: a.name.trim(), icon: a.icon, color: a.color, description: a.description, provider: a.provider, model: a.model,
    fallback_provider: a.fallbackProvider, fallback_model: a.fallbackModel, kind: a.kind, instructions: a.instructions,
    can_write: Number(a.canWrite), priority: a.priority, enabled: Number(a.enabled), project_ids: a.projectIds ? JSON.stringify(a.projectIds) : null
  })
  #map = (r: any): Agent => ({
    id: r.id, slug: r.slug, name: r.name, icon: r.icon, color: r.color, description: r.description, provider: r.provider, model: r.model,
    fallbackProvider: r.fallback_provider, fallbackModel: r.fallback_model, kind: r.kind, instructions: r.instructions, canWrite: !!r.can_write,
    priority: r.priority, enabled: !!r.enabled, projectIds: parse<string[] | null>(r.project_ids, null), builtinKey: r.builtin_key, sort: r.sort
  })

  #seed() {
    this.#db.tx(() => {
      defaultAgents.forEach(({ key, slug, ...seed }, sort) => {
        const row = this.#row({ ...seed, model: null, fallbackModel: null, priority: 'normal', enabled: true, projectIds: null })
        const existing = this.#db.get<{ id: string }>('SELECT id FROM agents WHERE builtin_key=?', key)
        if (existing) this.#db.update('agents', existing.id, { ...row, sort })
        else this.#db.insert('agents', { id: newId(), slug: this.#uniqueSlug(slug), ...row, builtin_key: key, sort })
      })
      const ids = new Map(this.#db.all<{ id: string; builtin_key: string }>('SELECT id,builtin_key FROM agents WHERE builtin_key IS NOT NULL').map(a => [a.builtin_key, a.id]))
      defaultTeams.forEach((team, sort) => {
        let id = this.#db.get<{ id: string }>('SELECT id FROM teams WHERE builtin_key=?', team.key)?.id
        if (id) this.#db.update('teams', id, { name: team.name, description: team.description, sort })
        else this.#db.insert('teams', { id: id = newId(), name: team.name, description: team.description, builtin_key: team.key, sort })
        this.#members(id, team.members.map(([key, kind, stage]) => ({ agentId: ids.get(key)!, kind, stage, enabled: true })))
      })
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
  removeTeam(id: string) {
    this.#db.run('DELETE FROM teams WHERE id=?', this.team(id).id)
    this.#changed()
  }

  /** Hazır uzman ve ekipleri ilk haline getirir; kullanıcının ekledikleri kalır. */
  reset() {
    this.#seed()
    this.#changed()
  }
}
