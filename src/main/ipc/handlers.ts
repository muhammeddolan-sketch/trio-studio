import fs from 'node:fs'
import { efforts } from '../../shared/models.ts'
import { walk } from '../projects/walk.ts'
import path from 'node:path'
import { settingDefs, type SettingKey } from '../../shared/constants/settings.ts'
import { s, type Schema } from '../../shared/schemas/schema.ts'
import { shellLanguages } from '../../shared/shell.ts'
import { clip, pageUrl } from '../../shared/text.ts'
import { projectDenyActions, type Attachment, type MemoryCategory } from '../../shared/types/domain.ts'
import type { AgentInput, TeamInput } from '../agents/agents.ts'
import { listBackups } from '../database/db.ts'
import { Git } from '../integrations/git.ts'
import { updateWorkingTree } from '../checkpoints/git.ts'
import { localAnswer, localModels } from '../providers/ollama.ts'
import { findServers } from '../integrations/preview.ts'
import { categories } from '../memory/memory.ts'
import { classifyCommand } from '../permissions/permissions.ts'
import type { Studio } from '../services/studio.ts'
import { findSkills } from '../skills/github.ts'

/** Pencereye ve işletim sistemine bağlı işler; testte sahtesi verilir. */
export interface Desktop {
  confirmGit?: (folder: string, operation: string, branch: string) => boolean
  confirmTrust?: (folder: string) => Promise<boolean>
  pickFolder: (title: string, from?: string) => Promise<string | null>
  saveText: (name: string, content: string) => Promise<string | null>
  reveal: (file: string) => void
  openFolder: (dir: string) => void
  openExternal: (url: string) => void
  /** Önizlenen sayfanın görüntüsü. */
  capture: () => Promise<Buffer>
  info: () => { version: string; electron: string; node: string; packaged: boolean; update: string | null }
  /** Kaydedilmemiş dosya sayısı; pencere kapanırken sorulur. */
  unsaved: (count: number) => void
  /** Kullanıcı kapanışı onaylarsa `prepare` çalışır ve uygulama yeniden açılır. */
  restart: (prepare: () => void) => Promise<void>
  /** İnen sürümü kurar ve Trio'yu yeniden açar; süren görev veya kaydedilmemiş dosya varsa önce sorar. */
  update: () => Promise<void>
}

const h = <I, O>(input: Schema<I>, run: (input: I) => O | Promise<O>) => ({ input, run })
const id = s.id()
const rel = s.string(400, 1)
const provider = s.oneOf('claude', 'codex', 'antigravity')
const skillRef = s.object({ projectId: s.nullable(id), id: s.string(400, 1) })
const mcpServer = s.object({ projectId: s.nullable(id), id: s.string(300, 1) })
const kind = s.oneOf('chat', 'plan', 'design', 'code', 'review', 'test', 'doc', 'research')
const withId = s.object({ id })
const inProject = s.object({ projectId: id })
const attachment: Schema<Attachment> = s.object({ id, name: s.string(160, 1), kind: s.oneOf('image', 'file'), size: s.int() })
const agentShape = {
  name: s.string(60, 1), icon: s.string(30), color: s.string(20), description: s.string(300), provider: s.nullable(provider), model: s.nullable(s.string(100)),
  fallbackProvider: s.nullable(provider), fallbackModel: s.nullable(s.string(100)), kind, instructions: s.string(8000), canWrite: s.boolean(),
  priority: s.oneOf('low', 'normal', 'high'), enabled: s.boolean(), projectIds: s.nullable(s.array(id, 500))
}
const agentInput = s.object(agentShape) as Schema<AgentInput>
const agentPatch = s.object(Object.fromEntries(Object.entries(agentShape).map(([k, v]) => [k, s.optional(v as Schema<unknown>)]))) as Schema<Partial<AgentInput>>
const teamInput = s.object({
  name: s.string(60, 1), description: s.string(300), members: s.array(s.object({ agentId: id, kind, stage: s.int(1, 20), enabled: s.boolean() }), 20)
}) as Schema<TeamInput>
const message = {
  text: s.string(200_000), attachments: s.array(attachment, 10), files: s.array(rel, 60), teamId: s.nullable(id), agentId: s.nullable(id),
  provider: s.nullable(provider), model: s.nullable(s.string(100)), effort: s.nullable(s.oneOf(...efforts))
}
const category = s.oneOf(...categories) as Schema<MemoryCategory>
const stringMap: Schema<unknown> = { parse: v => v }

export function createHandlers(studio: Studio, desktop: Desktop) {
  const { projects, files, conversations, engine, checkpoints, memory, agents, providers, indexer, processes, terminals, settings, obsidian, permissions, attachments, skills, mcp } = studio
  const root = (projectId: string) => projects.get(projectId).path
  const skillList = async (projectId: string | null) => skills.list(projectId && root(projectId), Object.values(await providers.plugins()).flat())
  const skillOf = async (ref: { projectId: string | null; id: string }) => {
    const found = (await skillList(ref.projectId)).find(k => k.id === ref.id)
    if (!found) throw new Error('Bu skill artık yok.')
    return found
  }
  const opened = (projectId: string | null) => (projectId ? projects.get(projectId) : null)

  return {
    'app.info': h(s.none(), () => ({ ...desktop.info(), dir: studio.dir, corruptFile: studio.corruptFile, restoredAt: studio.restoredAt })),
    'app.update': h(s.none(), () => desktop.update()),
    'app.external': h(s.object({ url: s.string(2000, 8) }), ({ url }) => {
      if (!/^https?:\/\//i.test(url)) throw new Error('Yalnızca web adresi açılabilir.')
      desktop.openExternal(url)
    }),
    'app.unsaved': h(s.object({ count: s.int(0, 10_000) }), ({ count }) => desktop.unsaved(count)),
    'app.stats': h(s.none(), () => {
      const week = Date.now() - 7 * 86_400_000
      const count = (sql: string, ...p: number[]) => studio.db.get<{ n: number }>(sql, ...p)!.n
      return { tasks: count("SELECT count(*) n FROM tasks WHERE status='succeeded'"), week: count("SELECT count(*) n FROM tasks WHERE status='succeeded' AND finished_at>?", week) }
    }),

    'settings.all': h(s.none(), () => settings.all()),
    'settings.set': h(s.object({ key: s.oneOf(...Object.keys(settingDefs)), value: stringMap }), ({ key, value }) => settings.set(key as SettingKey, value)),
    'settings.reset': h(s.object({ prefix: s.string(60, 1) }), ({ prefix }) => settings.reset(prefix)),

    'projects.list': h(s.none(), () => projects.list()),
    'projects.pick': h(s.none(), async () => {
      const folder = await desktop.pickFolder('Proje klasörünü seç')
      return folder ? projects.add(folder) : null
    }),
    'projects.create': h(s.object({ name: s.string(100, 1) }), async ({ name }) => {
      const parent = await desktop.pickFolder(`"${name}" nerede oluşturulsun?`)
      return parent ? projects.create(parent, name) : null
    }),
    'projects.open': h(withId, input => {
      const project = projects.open(input.id)
      settings.set('ui.lastProject', project.id)
      indexer.watch(project.missing ? null : project.id)
      return project
    }),
    'projects.close': h(s.none(), () => { settings.set('ui.lastProject', null); indexer.watch(null) }),
    'projects.update': h(s.object({
      id, name: s.optional(s.string(120, 1)), favorite: s.optional(s.boolean()),
      settings: s.optional(s.object({
        excludes: s.optional(s.array(s.string(200, 1), 200)), obsidianPage: s.optional(s.nullable(s.string(200))), autonomy: s.optional(s.oneOf('inherit', 'controlled', 'ask', 'full', 'limited', 'readonly', 'custom')),
        denied: s.optional(s.array(s.oneOf(...projectDenyActions), projectDenyActions.length)),
        verify: s.optional(s.array(s.object({ id, command: s.string(500, 1), approved: s.boolean(), auto: s.boolean() }), 20))
      }))
    }), async ({ id, ...patch }) => {
      const full = patch.settings?.autonomy === 'full'
      if (full) {
        const current = projects.get(id)
        if (current.settings.autonomy !== 'full' && !await desktop.confirmTrust?.(current.path)) return current
      }
      const project = projects.update(id, patch)
      // Beklenmez: onaylanan komut veya doğrulama dakikalarca sürebilir.
      if (full) void engine.releaseWaiting(id).catch(error => studio.bus.emit({ type: 'toast', kind: 'error', text: (error as Error).message }))
      if (patch.settings?.excludes) void indexer.refresh(id)
      return project
    }),
    'projects.archive': h(s.object({ id, cancelTasks: s.boolean() }), input => {
      const active = engine.activeTasks(input.id)
      if (active.length && !input.cancelTasks) throw new Error(`${active.length} görev sürüyor.`)
      for (const task of active) engine.cancel(task.id)
      projects.archive(input.id)
      if (settings.get('ui.lastProject') === input.id) { settings.set('ui.lastProject', null); indexer.watch(null) }
    }),
    'projects.restore': h(withId, input => projects.restore(input.id)),
    'projects.remove': h(withId, input => studio.removeProject(input.id)),
    'projects.relink': h(withId, async input => {
      const folder = await desktop.pickFolder('Projenin yeni klasörünü seç')
      return folder ? projects.relink(input.id, folder) : null
    }),

    'files.list': h(s.object({ projectId: id, dir: s.string(400) }), i => files.list(i.projectId, i.dir)),
    'files.read': h(s.object({ projectId: id, path: rel }), i => files.read(i.projectId, i.path)),
    'files.write': h(s.object({ projectId: id, path: rel, content: s.string(4_000_000), hash: s.string(64, 64) }), i => files.write(i.projectId, i.path, i.content, i.hash)),
    'files.create': h(s.object({ projectId: id, path: rel, dir: s.boolean() }), i => files.create(i.projectId, i.path, i.dir)),
    'files.rename': h(s.object({ projectId: id, from: rel, to: rel }), i => files.rename(i.projectId, i.from, i.to)),
    'files.trash': h(s.object({ projectId: id, path: rel }), i => files.remove(i.projectId, i.path)),
    'files.reveal': h(s.object({ projectId: id, path: s.string(400) }), i => desktop.reveal(files.absolute(i.projectId, i.path))),
    'files.search': h(s.object({ projectId: id, query: s.string(200) }), async i => (await indexer.use(i.projectId, store => store.search(i.query))) ?? []),
    'files.symbols': h(s.object({ projectId: id, query: s.string(200) }), async i => (await indexer.use(i.projectId, store => store.symbols(i.query))) ?? []),
    'files.suggest': h(s.object({ projectId: id, text: s.string(200_000), files: s.array(rel, 60), excluded: s.array(rel, 200) }), i => engine.selectFiles(i.projectId, i.text, i)),
    'index.status': h(inProject, i => indexer.status(i.projectId)),
    'index.refresh': h(inProject, i => { void indexer.refresh(i.projectId) }),

    'conversations.list': h(inProject, i => conversations.list(i.projectId)),
    'conversations.create': h(inProject, i => conversations.create(i.projectId)),
    'conversations.update': h(s.object({ id, title: s.optional(s.string(200)), pinned: s.optional(s.boolean()), archived: s.optional(s.boolean()), draft: s.optional(s.string(200_000)) }), ({ id, ...patch }) => conversations.update(id, patch)),
    'conversations.remove': h(withId, i => {
      if (engine.activeTasks().some(t => t.conversationId === i.id)) throw new Error('Bu sohbette görev sürüyor. Önce iptal et.')
      conversations.remove(i.id)
    }),
    'conversations.messages': h(s.object({ id, before: s.optional(s.int()), limit: s.optional(s.int(1, 200)) }), i => conversations.messages(i.id, i.before, i.limit)),
    'conversations.search': h(s.object({ projectId: id, query: s.string(200) }), i => conversations.search(i.projectId, i.query)),
    'conversations.fork': h(s.object({ messageId: id }), i => conversations.fork(i.messageId)),
    'conversations.export': h(withId, i => desktop.saveText(`${conversations.get(i.id).title.replace(/[\\/:*?"<>|]/g, ' ')}.md`, conversations.exportMarkdown(i.id))),
    'messages.remove': h(withId, i => {
      const { taskId } = conversations.message(i.id)
      if (taskId && engine.activeTasks().some(t => t.id === taskId)) throw new Error('Görev sürüyor. Önce iptal et.')
      conversations.removeMessage(i.id)
    }),

    'tasks.counts': h(s.none(), () => engine.taskCounts()),
    'tasks.list': h(s.object({ projectId: s.nullable(id) }), i => engine.list(i.projectId)),
    'tasks.events': h(withId, i => engine.events(i.id)),
    'tasks.preview': h(s.object({ projectId: id, conversationId: s.optional(s.nullable(id)), ...message }), ({ projectId, ...input }) => engine.preview(projectId, { ...input, skip: [] })),
    'tasks.send': h(s.object({ id, conversationId: id, ...message, excluded: s.array(rel, 200), skip: s.array(s.int(0, 50), 50), priority: s.int(-5, 5), dependsOn: s.array(id, 10) }), i => engine.send(i)),
    'tasks.cancel': h(withId, i => engine.cancel(i.id)),
    'tasks.pause': h(withId, i => engine.pause(i.id)),
    'tasks.resume': h(withId, i => engine.resume(i.id)),
    'tasks.retry': h(withId, i => engine.retry(i.id)),
    'tasks.rerun': h(withId, i => engine.rerun(i.id)),
    'tasks.plan': h(s.object({ id, apply: s.boolean() }), i => engine.decidePlan(i.id, i.apply)),
    'tasks.choose': h(s.object({ id, stepId: id, option: s.int(0, 3) }), i => engine.chooseOption(i.id, i.stepId, i.option)),
    'tasks.verifySuggestion': h(s.object({ id, approve: s.boolean() }), i => engine.decideVerify(i.id, i.approve)),
    'tasks.update': h(s.object({ id, priority: s.optional(s.int(-5, 5)), before: s.optional(s.nullable(id)) }), ({ id, ...patch }) => engine.update(id, patch)),
    'tasks.regenerate': h(s.object({ messageId: id }), i => engine.regenerate(i.messageId)),
    'tasks.edit': h(s.object({ messageId: id, content: s.string(200_000, 1) }), i => engine.editAndSend(i.messageId, i.content)),

    'approvals.list': h(s.none(), () => permissions.pending()),
    'approvals.decide': h(s.object({ id, approved: s.boolean(), always: s.optional(s.boolean()) }), async i => {
      const approval = await engine.decide(i.id, i.approved, i.always)
      if (approval.action === 'git.push' && i.approved && !approval.taskId) await Git.push(root(approval.projectId))
    }),

    'checkpoints.list': h(s.object({ projectId: id, path: s.optional(rel), taskId: s.optional(id) }), ({ projectId, ...filter }) => checkpoints.list(projectId, filter)),
    'checkpoints.diff': h(s.object({ fileId: s.int(1) }), i => checkpoints.diff(i.fileId)),
    'checkpoints.apply': h(s.object({ id, paths: s.optional(s.array(rel, 2000)), force: s.boolean() }), async i => {
      const checkpoint = checkpoints.get(i.id)
      const project = projects.get(checkpoint.projectId)
      if (checkpoint.taskId && checkpoint.files.some(f => (!i.paths || i.paths.includes(f.path)) &&
        (f.status === 'pending' || f.status === 'conflict') && permissions.verdict(project, `file.${f.action}`) === 'deny')) {
        throw new Error('Güncel proje izinleri bu dosya işlemini engelliyor.')
      }
      const result = checkpoints.apply(i.id, i)
      await engine.checkpointSettled(i.id)
      return result
    }),
    'checkpoints.reject': h(s.object({ id, paths: s.optional(s.array(rel, 2000)) }), async i => {
      const result = checkpoints.reject(i.id, i.paths)
      await engine.checkpointSettled(i.id)
      return result
    }),
    'checkpoints.revert': h(s.object({ id, paths: s.optional(s.array(rel, 2000)) }), i => checkpoints.revert(i.id, i.paths)),
    'checkpoints.keep': h(s.object({ id, fileId: s.int(1), hunks: s.array(s.int(), 2000) }), async i => {
      checkpoints.keepHunks(i.fileId, i.hunks)
      await engine.checkpointSettled(i.id)
    }),
    'checkpoints.rename': h(s.object({ id, name: s.string(120, 1) }), i => checkpoints.rename(i.id, i.name)),
    'checkpoints.usage': h(s.none(), () => checkpoints.usage()),
    'checkpoints.cleanup': h(s.object({ days: s.int(0, 3650) }), i => checkpoints.cleanup(i.days)),

    'memory.list': h(s.object({ projectId: id, query: s.string(200) }), i => memory.list(i.projectId, i.query)),
    'memory.add': h(s.object({ projectId: id, category, content: s.string(4000, 1) }), i => memory.add(i.projectId, { category: i.category, content: i.content, source: 'user' })),
    'memory.update': h(s.object({
      id, category: s.optional(category), content: s.optional(s.string(4000, 1)), importance: s.optional(s.oneOf(1, 2, 3)), pinned: s.optional(s.boolean()),
      status: s.optional(s.oneOf('active', 'suggested', 'disabled', 'outdated'))
    }), ({ id, ...patch }) => {
      const before = memory.get(id)
      const next = memory.update(id, patch)
      // Kabul edilen karar, kasa bağlıysa takip sayfasına da gider: otomatik yazma kapalıyken onay bekler.
      if (before.status === 'suggested' && next.status === 'active' && next.category === 'decision' && settings.get('obsidian.enabled')) {
        const project = projects.get(next.projectId)
        // Karar hafızaya girdi; kasa onu kabul etmezse (uzun, kodlu, sayfa taşınmış) yalnız bu söylenir.
        if (project.settings.obsidianPage) try { obsidian.queue(project, 'decision', next.content) } catch (error) { studio.bus.emit({ type: 'toast', kind: 'info', text: `Karar Obsidian'a gitmedi: ${(error as Error).message}` }) }
      }
      return next
    }),
    'memory.remove': h(withId, i => memory.remove(i.id)),

    'agents.list': h(s.none(), () => ({ agents: agents.list(), teams: agents.teams() })),
    'agents.create': h(agentInput, i => agents.create(i)),
    'agents.update': h(s.object({ id, patch: agentPatch }), i => agents.update(i.id, i.patch)),
    'agents.duplicate': h(withId, i => agents.duplicate(i.id)),
    'agents.remove': h(withId, i => agents.remove(i.id)),
    'agents.reset': h(s.none(), () => agents.reset()),
    'teams.save': h(s.object({ id: s.nullable(id), team: teamInput }), i => agents.saveTeam(i.id, i.team)),
    'teams.suggest': h(s.object({ projectId: id, pace: s.oneOf('fast', 'solid'), focus: s.oneOf('code', 'design') }), async ({ projectId, ...wish }) => {
      const project = projects.get(projectId)
      const { entries } = await walk(project.path, { excludes: project.settings.excludes })
      return agents.suggestTeam(project, entries.map(e => e.path), wish)
    }),
    'teams.remove': h(withId, i => agents.removeTeam(i.id)),

    'skills.list': h(s.object({ projectId: s.nullable(id) }), i => skillList(i.projectId)),
    'skills.read': h(skillRef, async i => clip(skills.text(await skillOf(i)), 60_000)),
    'skills.addFolder': h(s.none(), async () => {
      const folder = await desktop.pickFolder('Skill klasörünü seç')
      return folder ? skills.add(folder) : []
    }),
    'skills.find': h(s.object({ url: s.string(500, 1) }), i => findSkills(i.url)),
    'skills.addGithub': h(s.object({ url: s.string(500, 1), path: s.string(500, 1), name: s.string(100, 1) }), i => skills.addFromGithub(i.url, i.path, i.name)),
    'skills.remove': h(skillRef, async i => {
      skills.remove(await skillOf(i))
      settings.set('skills.auto', settings.get('skills.auto').filter(x => x !== i.id))
    }),

    'mcp.list': h(s.object({ projectId: s.nullable(id) }), i => mcp.list(opened(i.projectId))),
    'mcp.mode': h(s.object({ projectId: s.nullable(id), id: s.string(300, 1), mode: s.oneOf('off', 'ask', 'read') }), i => mcp.setMode(opened(i.projectId), i.id, i.mode)),
    'mcp.check': h(mcpServer, i => mcp.check(opened(i.projectId), i.id)),
    'mcp.connectors': h(s.none(), () => mcp.connectors()),
    'mcp.connector': h(s.object({ name: s.string(300, 1), mode: s.oneOf('off', 'ask', 'read') }), i => mcp.setConnector(i.name, i.mode)),
    'mcp.login': h(mcpServer, i => mcp.login(opened(i.projectId), i.id, desktop.openExternal)),
    'mcp.logout': h(mcpServer, i => mcp.logout(opened(i.projectId), i.id)),

    'providers.list': h(s.none(), () => providers.list()),
    'ollama.models': h(s.none(), () => localModels()),
    'ollama.answer': h(s.object({ model: s.string(200, 1), prompt: s.string(16000, 1) }), i => localAnswer(i.model, i.prompt)),
    'providers.discover': h(s.none(), () => providers.discover()),
    'quota.list': h(s.none(), () => providers.quotas()),
    'quota.refresh': h(s.object({ provider: s.optional(provider) }), i => providers.refreshQuota(i.provider, 0)),

    'processes.list': h(inProject, i => processes.list(i.projectId)),
    'processes.stop': h(withId, i => processes.stop(i.id)),
    'processes.verify': h(s.object({ projectId: id, commandId: id }), i => {
      const command = projects.get(i.projectId).settings.verify.find(v => v.id === i.commandId)
      if (!command?.approved) throw new Error('Komut önce onaylanmalı.')
      return processes.run({ projectId: i.projectId, taskId: null, command: command.command, cwd: root(i.projectId) }).info
    }),
    'commands.classify': h(s.object({ command: s.string(500) }), i => classifyCommand(i.command)),

    'git.status': h(inProject, i => Git.status(root(i.projectId))),
    'git.branches': h(inProject, i => Git.branches(root(i.projectId))),
    'git.update': h(s.object({ projectId: id, operation: s.oneOf('switch', 'create', 'pull'), branch: s.string(240, 1) }), async i => {
      const project = projects.get(i.projectId)
      if (project.archivedAt || project.missing || permissions.verdict(project, 'command.run') === 'deny') throw new Error('Bu projede Git işlemi engellendi.')
      if (engine.activeTasks(i.projectId).length) throw new Error('Önce proje görevlerini tamamla.')
      if (/[\x00-\x1f\x7f]/.test(i.branch)) throw new Error('Dal adı geçersiz.')
      const operation = { switch: 'Dala geç', create: 'Dal oluştur ve geç', pull: 'Uzak değişiklikleri al (yalnız ileri sarma)' }[i.operation]
      if (!desktop.confirmGit?.(project.path, operation, i.branch)) return false
      await updateWorkingTree(project.path, i.operation, i.branch)
      return true
    }),
    'git.diff': h(s.object({ projectId: id, path: rel }), i => Git.diff(root(i.projectId), i.path)),
    'git.resolve': h(s.object({ projectId: id, path: rel }), i => Git.resolve(root(i.projectId), i.path)),
    'git.log': h(inProject, i => Git.log(root(i.projectId))),
    'git.commit': h(s.object({ projectId: id, paths: s.array(rel, 2000), message: s.string(4000, 1) }), i => Git.commit(root(i.projectId), i.paths, i.message)),
    'git.push': h(inProject, async i => {
      const project = projects.get(i.projectId)
      const status = await Git.status(project.path)
      if (!status.target) throw new Error('Uzak depo tanımlı değil.')
      const verdict = permissions.verdict(projects.get(i.projectId), 'git.push')
      if (verdict === 'deny') throw new Error('Yetki ayarı push işlemine izin vermiyor.')
      if (verdict === 'allow') {
        await Git.push(root(i.projectId))
        return null
      }
      const approval = permissions.request({ projectId: project.id, action: 'git.push', risk: 'high', title: `${status.branch} dalı gönderilecek`, details: [`git push (${status.target}, ${status.upstream ? `${status.ahead} commit` : 'yeni dal'})`] })
      return approval
    }),

    'terminal.list': h(inProject, i => terminals.list(i.projectId)),
    'terminal.create': h(s.object({ projectId: id, cols: s.int(2, 500), rows: s.int(1, 300) }), i => terminals.create(i.projectId, root(i.projectId), settings.get('terminal.shell'), i.cols, i.rows)),
    'terminal.run': h(s.object({ projectId: id, language: s.oneOf(...shellLanguages), command: s.string(20_000, 1) }), i => terminals.run(i.projectId, root(i.projectId), settings.get('terminal.shell'), i.language, i.command)),
    'terminal.history': h(withId, i => terminals.history(i.id)),
    'terminal.write': h(s.object({ id, data: s.string(100_000) }), i => terminals.write(i.id, i.data)),
    'terminal.resize': h(s.object({ id, cols: s.int(2, 500), rows: s.int(1, 300) }), i => terminals.resize(i.id, i.cols, i.rows)),
    'terminal.close': h(withId, i => terminals.close(i.id)),

    'preview.servers': h(inProject, async i => {
      const has = (name: string) => fs.existsSync(path.join(root(i.projectId), name))
      // Derleme isteyen projenin index.html dosyası sunucusuz boş açılır; yalnız düz site doğrudan önerilir.
      return [
        ...(has('index.html') && !has('package.json') ? [{ url: pageUrl(i.projectId, 'index.html'), title: 'index.html' }] : []),
        ...await findServers([...processes.list(i.projectId).map(p => p.output), ...terminals.list(i.projectId).map(t => terminals.history(t.id))])
      ]
    }),
    'preview.capture': h(s.none(), async () => attachments.add('onizleme.png', await desktop.capture())),
    'attachments.image': h(s.object({ name: s.string(160), data: { parse: v => { if (!(v instanceof Uint8Array) || v.length > 15_000_000) throw new Error('Geçersiz görsel'); return v } } as Schema<Uint8Array> }), i => attachments.add(i.name || 'pano.png', Buffer.from(i.data))),

    'obsidian.status': h(s.none(), () => ({ ...obsidian.status(), pages: obsidian.pages() })),
    'obsidian.pick': h(s.none(), async () => {
      const folder = await desktop.pickFolder('Obsidian kasasını seç')
      if (!folder) return null
      settings.set('obsidian.vault', folder)
      return obsidian.status()
    }),
    'obsidian.suggest': h(inProject, i => obsidian.suggest(projects.get(i.projectId))),
    'obsidian.page': h(inProject, i => obsidian.read(projects.get(i.projectId))),
    'obsidian.notes': h(inProject, i => obsidian.list(i.projectId)),
    'obsidian.queue': h(s.object({ projectId: id, kind: s.oneOf('decision', 'measurement', 'status', 'next'), text: s.string(4000, 1) }), i => obsidian.queue(projects.get(i.projectId), i.kind, i.text)),
    'obsidian.write': h(s.object({ projectId: id, id }), i => obsidian.write(projects.get(i.projectId), i.id)),
    'obsidian.reject': h(withId, i => obsidian.reject(i.id)),

    'storage.info': h(s.none(), () => ({
      dir: studio.dir, database: fs.statSync(path.join(studio.dir, 'trio.db')).size, checkpoints: checkpoints.usage(),
      backups: listBackups(studio.dir).map(b => ({ name: b.name, size: b.size, at: fs.statSync(b.file).mtimeMs }))
    })),
    'storage.backup': h(s.none(), () => studio.maintain(true)),
    'storage.open': h(s.none(), () => desktop.openFolder(studio.dir)),
    'storage.restore': h(s.object({ name: s.string(80, 1) }), ({ name }) => {
      const found = listBackups(studio.dir).find(b => b.name === name)
      if (!found) throw new Error('Yedek bulunamadı.')
      if (engine.runningCount()) throw new Error('Görev sürerken yedekten dönülemez.')
      return desktop.restart(() => fs.writeFileSync(path.join(studio.dir, 'geri-yukle.txt'), name))
    })
  }
}
export type Handlers = ReturnType<typeof createHandlers>
export type Channel = keyof Handlers

export async function dispatch(handlers: Handlers, channel: unknown, input: unknown) {
  if (typeof channel !== 'string' || !Object.hasOwn(handlers, channel)) throw new Error('Bilinmeyen işlem.')
  const handler = handlers[channel as Channel] as { input: Schema<unknown>; run: (input: unknown) => unknown }
  return handler.run(handler.input.parse(input))
}
