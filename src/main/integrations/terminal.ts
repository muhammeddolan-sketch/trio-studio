import type { IPty } from 'node-pty'
import { newId } from '../database/db.ts'
import type { Bus } from '../services/bus.ts'

export interface TerminalInfo { id: string; projectId: string; title: string; exited: number | null }
interface Session { info: TerminalInfo; pty: IPty; history: string; pending: string; timer: NodeJS.Timeout | undefined }

/** Kullanıcının kendi kabuğu. Asistanlar buraya yazamaz. */
export class Terminals {
  readonly #bus: Bus
  readonly #sessions = new Map<string, Session>()
  #count = 0
  constructor(bus: Bus) { this.#bus = bus }

  list(projectId: string) { return [...this.#sessions.values()].map(s => s.info).filter(i => i.projectId === projectId) }

  async create(projectId: string, cwd: string, shell: string, cols: number, rows: number) {
    const { spawn } = await import('node-pty')
    const env = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v !== undefined && !/^(ELECTRON_|TRIO_)/.test(k))) as Record<string, string>
    const pty = spawn(shell, shell.includes('powershell') || shell.includes('pwsh') ? ['-NoLogo'] : [], { name: 'xterm-256color', cwd, cols, rows, env })
    const info: TerminalInfo = { id: newId(), projectId, title: `${shell.replace(/\.exe$/, '')} ${++this.#count}`, exited: null }
    const session: Session = { info, pty, history: '', pending: '', timer: undefined }
    this.#sessions.set(info.id, session)
    pty.onData(data => {
      session.history = (session.history + data).slice(-200_000)
      session.pending += data
      session.timer ??= setTimeout(() => this.#flush(session), 12)
    })
    pty.onExit(({ exitCode }) => {
      this.#flush(session)
      info.exited = exitCode
      this.#bus.emit({ type: 'terminal.exit', id: info.id, code: exitCode })
    })
    return info
  }
  #flush(session: Session) {
    clearTimeout(session.timer)
    session.timer = undefined
    if (session.pending) this.#bus.emit({ type: 'terminal.data', id: session.info.id, data: session.pending })
    session.pending = ''
  }
  #get(id: string) {
    const session = this.#sessions.get(id)
    if (!session) throw new Error('Terminal bulunamadı.')
    return session
  }
  history(id: string) { const s = this.#get(id); s.pending = ''; return s.history }
  write(id: string, data: string) { const s = this.#get(id); if (s.info.exited === null) s.pty.write(data) }
  resize(id: string, cols: number, rows: number) { const s = this.#get(id); if (s.info.exited === null) s.pty.resize(cols, rows) }
  close(id: string) {
    const session = this.#sessions.get(id)
    this.#sessions.delete(id)
    clearTimeout(session?.timer)
    if (session && session.info.exited === null) session.pty.kill()
  }
  closeAll() { for (const id of [...this.#sessions.keys()]) this.close(id) }
}
