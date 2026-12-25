import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after } from 'node:test'
import { Checkpoints } from '../src/main/checkpoints/checkpoints.ts'
import { openDatabase } from '../src/main/database/db.ts'
import { MemoryStore } from '../src/main/memory/memory.ts'
import { Files } from '../src/main/projects/files.ts'
import { Projects } from '../src/main/projects/projects.ts'
import { Bus } from '../src/main/services/bus.ts'
import { Conversations } from '../src/main/services/conversations.ts'
import { SettingsService } from '../src/main/services/settings.ts'
import type { AppEvent } from '../src/shared/types/domain.ts'

const made: string[] = []
export const closers: (() => void)[] = []
after(async () => {
  for (const close of closers) try { close() } catch {}
  // Kapatılan süreç klasörünü birkaç yüz milisaniye daha tutabilir.
  for (const dir of made) for (const until = Date.now() + 5000; ;) try { fs.rmSync(dir, { recursive: true, force: true }); break } catch (error) {
    if (Date.now() > until) throw error
    await new Promise(r => setTimeout(r, 100))
  }
})

export function tempDir() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'trio-test-')))
  made.push(dir)
  return dir
}

export function writeFiles(root: string, files: Record<string, string | Buffer>) {
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(root, rel)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
  }
}

export const readText = (root: string, rel: string) => fs.readFileSync(path.join(root, rel), 'utf8')

export function core(files: Record<string, string | Buffer> = {}) {
  const dir = tempDir()
  const root = path.join(dir, 'proje')
  fs.mkdirSync(root)
  writeFiles(root, files)
  const { db } = openDatabase(path.join(dir, 'veri'))
  const bus = new Bus()
  const events: AppEvent[] = []
  bus.on(e => events.push(e))
  const settings = new SettingsService(db, bus)
  const projects = new Projects(db, bus)
  const checkpoints = new Checkpoints(db, bus, projects, path.join(dir, 'veri', 'surumler'))
  const trashed: string[] = []
  const fileService = new Files(projects, checkpoints, bus, async file => { trashed.push(file); fs.rmSync(file, { recursive: true }) })
  const conversations = new Conversations(db, bus)
  const memory = new MemoryStore(db, bus)
  const project = projects.add(root)
  closers.push(() => db.close())
  return { dir, root, db, bus, events, settings, projects, checkpoints, files: fileService, trashed, conversations, memory, project }
}
