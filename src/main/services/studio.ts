import fs from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import type { Checkpoint, Task } from '../../shared/types/domain.ts'
import { Agents } from '../agents/agents.ts'
import { Checkpoints } from '../checkpoints/checkpoints.ts'
import { createBackup, listBackups, openDatabase, type Db } from '../database/db.ts'
import { Indexer } from '../indexing/indexer.ts'
import { Obsidian } from '../integrations/obsidian.ts'
import { Terminals } from '../integrations/terminal.ts'
import { Accounts, type Seal } from '../mcp/accounts.ts'
import { Mcp } from '../mcp/mcp.ts'
import { MemoryStore } from '../memory/memory.ts'
import { Engine } from '../orchestrator/engine.ts'
import { Workspaces } from '../orchestrator/workspace.ts'
import { Permissions } from '../permissions/permissions.ts'
import { Files } from '../projects/files.ts'
import { Projects } from '../projects/projects.ts'
import { Providers } from '../providers/registry.ts'
import type { Command } from '../providers/types.ts'
import { Skills } from '../skills/skills.ts'
import { Attachments } from './attachments.ts'
import { Bus } from './bus.ts'
import { Conversations } from './conversations.ts'
import { Processes } from './processes.ts'
import { SettingsService } from './settings.ts'

export interface StudioOptions {
  dir: string
  indexWorker: URL
  trash: (file: string) => Promise<void>
  notify: (title: string, body: string, projectId: string) => void
  /** İnternet var mı? Verilmezse var sayılır. */
  online?: () => Promise<boolean>
  seal: Seal
  /** Yalnız testlerde: üç aracın yerine geçen betik. */
  fakeCli?: Command | null
  /** Araçların kendi ayarlarının durduğu kullanıcı klasörü. Testte gerçek klasöre bakılmaz. */
  home?: string
}

/** Electron'dan bağımsız çekirdek. Pencere kapanırken ve testte aynı biçimde kurulur. */
export function createStudio(options: StudioOptions) {
  const { dir } = options
  const at = (...parts: string[]) => path.join(dir, ...parts)
  const { db, corruptFile, restoredAt } = openDatabase(dir)
  const bus = new Bus()
  const settings = new SettingsService(db, bus)
  const projects = new Projects(db, bus)
  const conversations = new Conversations(db, bus)
  const memory = new MemoryStore(db, bus)
  const agents = new Agents(db, bus)
  const permissions = new Permissions(db, bus, settings)
  const checkpoints = new Checkpoints(db, bus, projects, at('surumler'))
  const files = new Files(projects, checkpoints, bus, options.trash)
  const providers = new Providers(db, bus, settings, options.fakeCli ?? null, options.online)
  const indexer = new Indexer({ dir: at('dizin'), bus, projects, settings, worker: options.indexWorker })
  const workspaces = new Workspaces(at('calisma'))
  const processes = new Processes(bus)
  const terminals = new Terminals(bus)
  const attachments = new Attachments(at('ekler'))
  const obsidian = new Obsidian(db, bus, settings, permissions)
  const home = options.home ?? homedir()
  const skills = new Skills(home, at('skiller'))
  const mcp = new Mcp({ settings, permissions, providers, home, accounts: new Accounts(at('mcp-oturum.bin'), options.seal) })
  const engine = new Engine({
    db, bus, settings, projects, conversations, agents, memory, checkpoints, permissions, providers, workspaces, indexer, processes, skills, mcp,
    attachmentPath: a => attachments.path(a), notes: (project, text) => obsidian.context(project, text),
    finished: (task: Task, completed: Checkpoint[]) => {
      if (!task.route.write || !settings.get('obsidian.enabled')) return
      const project = projects.get(task.projectId)
      if (!project.settings.obsidianPage || permissions.verdict(project, 'obsidian.write') === 'deny') return
      const changed = new Set(completed.flatMap(c => c.files.filter(f => f.status === 'applied').map(f => f.path)))
      const result = conversations.message(task.replyId).content
      try {
        obsidian.queueTaskResult(project, `${task.title}. ${changed.size} dosya değişti. ${task.note ?? ''} ${result}`)
      } catch (error) {
        bus.emit({ type: 'toast', kind: 'info', text: `Görev sonucu Obsidian'a eklenemedi. ${(error as Error).message}` })
      }
    }, notify: options.notify, emptyDir: at('bos')
  })
  let hourly: NodeJS.Timeout | undefined

  return {
    dir, db, bus, settings, projects, conversations, memory, agents, permissions, checkpoints, files, providers, indexer, processes, terminals, attachments, obsidian, engine, workspaces, skills, mcp,
    corruptFile, restoredAt,

    start() {
      const recovered = checkpoints.recover()
      conversations.settleStreaming()
      engine.start()
      providers.start()
      void this.maintain()
      // Günlerce açık kalan uygulamada da yedek bir günden eski olmasın.
      hourly = setInterval(() => void this.maintain(), 3_600_000)
      hourly.unref()
      return recovered
    },

    /** Günlük yedek ve eski kayıt temizliği. */
    async maintain(force = false) {
      const latest = listBackups(dir)[0]
      if (force || !latest || Date.now() - fs.statSync(latest.file).mtimeMs > 20 * 3_600_000) {
        await createBackup(db, dir, settings.get('storage.backups'))
        checkpoints.cleanup(settings.get('storage.checkpointDays'))
        db.run('DELETE FROM task_events WHERE at<?', Date.now() - 90 * 86_400_000)
        const used = new Set(db.all<{ attachments: string }>("SELECT attachments FROM messages WHERE attachments<>'[]'").flatMap(r => (JSON.parse(r.attachments) as { id: string }[]).map(a => a.id)))
        attachments.cleanup(used)
      }
    },

    removeProject(id: string) {
      projects.remove(id)
      indexer.remove(id)
      workspaces.remove(id)
    },

    async stop() {
      clearInterval(hourly)
      await engine.stop()
      mcp.stop()
      providers.stop()
      processes.stopAll()
      terminals.closeAll()
      await indexer.close()
      db.close()
    }
  }
}
export type Studio = ReturnType<typeof createStudio>
export type { Db }
