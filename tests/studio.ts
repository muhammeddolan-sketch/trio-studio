import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Agents } from '../src/main/agents/agents.ts'
import { Indexer } from '../src/main/indexing/indexer.ts'
import { Engine } from '../src/main/orchestrator/engine.ts'
import { Workspaces } from '../src/main/orchestrator/workspace.ts'
import { Accounts } from '../src/main/mcp/accounts.ts'
import { Mcp } from '../src/main/mcp/mcp.ts'
import { Permissions } from '../src/main/permissions/permissions.ts'
import { Providers } from '../src/main/providers/registry.ts'
import { Processes } from '../src/main/services/processes.ts'
import { Skills } from '../src/main/skills/skills.ts'
import type { SendInput, Task, TaskStatus } from '../src/shared/types/domain.ts'
import { closers, core } from './helpers.ts'

/** Aynı aşamada iki uzman, sonra kod, sonra iki denetçi: aşamaları ve eşzamanlılığı sınayan testlerin ekibi. Test uzmanı ayrı araçta: biri düşerken öbürünün sürdüğü görülsün. */
export function fullTeam(agents: Agents) {
  agents.update(agents.list().find(a => a.builtinKey === 'test')!.id, { provider: 'antigravity', fallbackProvider: 'codex' })
  const members = ([['manager', 'plan', 1], ['design', 'design', 1], ['frontend', 'code', 2], ['review', 'review', 3], ['test', 'test', 3]] as const)
    .map(([key, kind, stage]) => ({ agentId: agents.list().find(a => a.builtinKey === key)!.id, kind, stage, enabled: true }))
  return agents.saveTeam(null, { name: 'Beşli', description: '', members })
}

export const fakeCli = fileURLToPath(new URL('./fakes/cli.mjs', import.meta.url))

/** Gerçek çekirdek, sahte araçlar: kuyruk, kopya, izin ve yazma yolu gerçektir. */
export async function studio(files: Record<string, string | Buffer> = {}, quota: Record<string, { h?: number; w?: number }> = {}, cli?: string[]) {
  const c = core(files)
  const stateFile = path.join(c.dir, 'durum.json')
  const setQuota = (q: typeof quota) => fs.writeFileSync(stateFile, JSON.stringify({ quota: q }))
  setQuota(quota)
  // Kendi testi dışında kapalı: her yazma görevine bir çağrı daha eklerdi.
  c.settings.set('tasks.crossReview', false)
  const agents = new Agents(c.db, c.bus)
  const permissions = new Permissions(c.db, c.bus, c.settings)
  const internet = { on: true }
  const providers = new Providers(c.db, c.bus, c.settings, { file: process.execPath, prefix: cli ?? [fakeCli, stateFile] }, async () => internet.on)
  const workspaces = new Workspaces(path.join(c.dir, 'calisma'))
  const indexer = new Indexer({ dir: path.join(c.dir, 'dizin'), bus: c.bus, projects: c.projects, settings: c.settings, worker: new URL('../src/main/indexing/worker.ts', import.meta.url) })
  const processes = new Processes(c.bus)
  const home = path.join(c.dir, 'ev')
  const skills = new Skills(home, path.join(c.dir, 'skiller'))
  const accountFile = path.join(c.dir, 'oturum.bin')
  // Uygulamadaki şifrelemenin yerine geçer: dosyada düz metin durmadığı görülebilsin.
  const accounts = () => new Accounts(accountFile, { encrypt: text => Buffer.from(Buffer.from(text).toString('base64')), decrypt: data => Buffer.from(String(data), 'base64').toString() })
  const makeMcp = () => new Mcp({ settings: c.settings, permissions, providers, home, accounts: accounts() })
  const mcp = makeMcp()
  const notes: string[] = []
  const make = () => new Engine({
    ...c, agents, permissions, providers, workspaces, indexer, processes, skills, mcp, attachmentPath: a => path.join(c.dir, a.name), notes: async () => null,
    finished: () => {}, notify: title => notes.push(title), emptyDir: path.join(c.dir, 'bos')
  })
  const engine = make()
  closers.unshift(() => { processes.stopAll(); void engine.stop(); mcp.stop(); void indexer.close() })
  await providers.refreshQuota()
  let n = 0
  const send = (text: string, extra: Partial<SendInput> = {}) => engine.send({
    id: `mesaj-${++n}`, conversationId: extra.conversationId ?? c.conversations.create(c.project.id).id, text, attachments: [], files: [], excluded: [],
    teamId: null, agentId: null, provider: null, model: null, effort: null, skip: [], priority: 0, dependsOn: [], ...extra
  })
  const wait = async (id: string, ...status: TaskStatus[]) => {
    const wanted = status.length ? status : (['succeeded', 'failed', 'cancelled', 'approval', 'quota', 'paused', 'recovery'] as TaskStatus[])
    for (let i = 0; i < 1500; i++) {
      const task = engine.get(id)
      if (wanted.includes(task.status)) return task
      await new Promise(r => setTimeout(r, 10))
    }
    throw new Error(`Beklenen durum gelmedi: ${engine.get(id).status} ${engine.get(id).error}`)
  }
  const calls = () => (fs.existsSync(stateFile + '.log') ? fs.readFileSync(stateFile + '.log', 'utf8').split('\n').slice(0, -1).map(l => JSON.parse(l)) : [])
  const reply = (task: Task) => c.conversations.message(task.replyId)
  return { ...c, agents, permissions, providers, skills, mcp, makeMcp, accountFile, workspaces, indexer, processes, engine, make, send, wait, calls, reply, setQuota, notes, internet }
}
