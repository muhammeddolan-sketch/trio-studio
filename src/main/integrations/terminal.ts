import type { IPty } from 'node-pty'
import type { ShellLanguage } from '../../shared/shell.ts'
import { newId } from '../database/db.ts'
import type { Bus } from '../services/bus.ts'

export interface TerminalInfo { id: string; projectId: string; title: string; exited: number | null }
interface Session {
  info: TerminalInfo; pty: IPty; shell: string; cwd: string; history: string; pending: string; timer: NodeJS.Timeout | undefined
  /** Son tuştan sonra gelen çıktı: kabuğun boşta olup olmadığı buradan anlaşılır. */
  tail: string
  /** Kabuk hazır olunca yazılacak komut. */
  queued: string | null
  late: NodeJS.Timeout | undefined
}

/** İstemi özelleştirilmiş kabuk tanınamaz; komut en geç bu süre sonunda yazılır. */
const promptWait = 8000
/** Xterm'in kendiliğinden verdiği yanıtlar (odak, imleç yeri, kimlik); kullanıcı bir şey yazmış sayılmaz. */
const reply = /^(?:\x1b\[(?:[IO]|[?>]?[\d;]*[cRn]))+$/

/** Kabuk proje klasöründe ve boşta mı: ekranın sonu yalnız istemden mi oluşuyor? Dar terminalde uzun istem birkaç satıra bölünür. */
export function atPrompt(output: string, cwd: string) {
  const lines = output.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[\d;]*H/g, '\n').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .split(/[\r\n]+/).map(l => l.trim()).filter(Boolean).reverse()
  let rest = `${cwd}>`.toLowerCase()
  for (const line of lines) {
    if (line.replace(/^\([^)]*\) /, '').replace(/^PS /, '').toLowerCase() === rest) return true
    const part = line.toLowerCase()
    if (!rest.endsWith(part)) return false
    rest = rest.slice(0, -part.length).trimEnd()
  }
  return false
}

/** Kod bloğunu, seçilen kabuğa yazılacak girdiye çevirir. */
export function prepareCommand(language: ShellLanguage, text: string, preferred: string) {
  const cmd = ['cmd', 'bat', 'batch', 'dos'].includes(language)
  const powershell = ['powershell', 'pwsh', 'ps1', 'ps'].includes(language)
  let lines = text.split(/\r\n|\r|\n/)
  // Oturum dökümünde yalnız istemle başlayan satırlar komuttur, kalanı çıktıdır.
  const prompt = /^\s*(?:\$ +|PS [a-z]:\\[^>]*> *)/i
  if (lines.some(l => prompt.test(l))) lines = lines.filter(l => prompt.test(l)).map(l => l.replace(prompt, ''))
  let body = lines.join('\n')
  // Bash'in satır sonu ters bölüsünü Windows kabukları tanımaz.
  if (!cmd && !powershell) body = body.replace(/[ \t]\\\n[ \t]*/g, ' ')
  // Windows PowerShell 5.1 "&&" ve "||" bilmez; dili genel olan blok o durumda cmd ile çalışır.
  const shell = cmd ? 'cmd.exe' : powershell ? (preferred === 'cmd.exe' ? 'powershell.exe' : preferred)
    : preferred === 'powershell.exe' && /&&|\|\|/.test(body) ? 'cmd.exe' : preferred
  if (shell === 'cmd.exe') body = body.split('\n').filter(l => !/^\s*#/.test(l)).join('\n')
  // Sekme tuşu kabukta tamamlama başlatır.
  body = body.replaceAll('\t', '  ').trim()
  if (!body) throw new Error('Bu blokta çalıştırılacak komut yok.')
  if (/[\x00-\x09\x0b-\x1f\x7f-\x9f]/.test(body)) throw new Error('Komutta görünmeyen denetim karakteri var, çalıştırılmadı.')
  return { shell, input: body.replaceAll('\n', '\r') + '\r' }
}

/** Kullanıcının kendi kabuğu. Asistanlar buraya yazamaz; `run` yalnız kullanıcının tıkladığı komut içindir. */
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
    const session: Session = { info, pty, shell, cwd, history: '', pending: '', timer: undefined, tail: '', queued: null, late: undefined }
    this.#sessions.set(info.id, session)
    pty.onData(data => {
      session.history = (session.history + data).slice(-200_000)
      session.tail = (session.tail + data).slice(-4000)
      session.pending += data
      session.timer ??= setTimeout(() => this.#flush(session), 12)
      if (session.queued !== null && atPrompt(session.tail, cwd)) this.#release(session)
    })
    pty.onExit(({ exitCode }) => {
      this.#flush(session)
      clearTimeout(session.late)
      info.exited = exitCode
      this.#bus.emit({ type: 'terminal.exit', id: info.id, code: exitCode })
    })
    return info
  }

  /**
   * Komutu proje klasöründe çalıştırır. Yalnız boşta ve o klasörde duran terminal yeniden kullanılır:
   * çalışan bir sunucunun girdisine yazılmaz. Yeni terminalde komut, istem görününce yazılır.
   */
  async run(projectId: string, cwd: string, preferred: string, language: ShellLanguage, text: string) {
    const { shell, input } = prepareCommand(language, text, preferred)
    const idle = [...this.#sessions.values()].find(s => s.info.projectId === projectId && s.info.exited === null && s.shell === shell && s.queued === null && atPrompt(s.tail, cwd))
    if (idle) { this.write(idle.info.id, input); return idle.info }
    const info = await this.create(projectId, cwd, shell, 100, 20)
    const session = this.#get(info.id)
    session.queued = input
    if (atPrompt(session.tail, cwd)) this.#release(session)
    else session.late = setTimeout(() => this.#release(session), promptWait)
    return info
  }
  #release(session: Session) {
    clearTimeout(session.late)
    const { queued } = session
    session.queued = null
    if (queued !== null && this.#sessions.has(session.info.id)) this.write(session.info.id, queued)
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
  write(id: string, data: string) {
    const s = this.#get(id)
    if (s.info.exited !== null) return
    if (!reply.test(data)) s.tail = ''
    s.pty.write(data)
  }
  resize(id: string, cols: number, rows: number) { const s = this.#get(id); if (s.info.exited === null) s.pty.resize(cols, rows) }
  close(id: string) {
    const session = this.#sessions.get(id)
    this.#sessions.delete(id)
    clearTimeout(session?.timer)
    clearTimeout(session?.late)
    if (session && session.info.exited === null) session.pty.kill()
  }
  closeAll() { for (const id of [...this.#sessions.keys()]) this.close(id) }
}
