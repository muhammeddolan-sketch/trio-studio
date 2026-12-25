import type { ActionKind, Approval, Project, Verdict } from '../../shared/types/domain.ts'
import { newId, parse, type Db } from '../database/db.ts'
import type { Bus } from '../services/bus.ts'
import type { SettingsService } from '../services/settings.ts'

/** Bütün işlemlerin geçtiği tek kapı. Uzman talimatı veya proje dosyası buradaki kararı değiştiremez. */
export class Permissions {
  readonly #db: Db
  readonly #bus: Bus
  readonly #settings: SettingsService
  /** Kararını bekleyen çalışan araçlar. */
  readonly #waiting = new Map<string, (answer: { approved: boolean; always: boolean }) => void>()

  constructor(db: Db, bus: Bus, settings: SettingsService) {
    this.#db = db
    this.#bus = bus
    this.#settings = settings
  }

  verdict(project: Project, action: ActionKind): Verdict {
    const autonomy = project.settings.autonomy === 'inherit' ? this.#settings.get('permissions.autonomy') : project.settings.autonomy
    if (autonomy === 'readonly' || (autonomy === 'custom' && project.settings.denied?.some(kind => kind === action))) return 'deny'
    switch (action) {
      case 'command.run':
      case 'package.install':
      case 'package.remove': {
        const policy = this.#settings.get(`permissions.${action}`)
        return autonomy === 'trusted' && policy !== 'deny' ? 'allow' : policy
      }
      case 'file.create':
      case 'file.modify': return autonomy === 'ask' || autonomy === 'custom' ? 'ask' : 'allow'
      case 'file.delete': {
        const verdict = this.#settings.get('permissions.file.delete')
        return verdict === 'allow' && (autonomy === 'ask' || autonomy === 'custom') ? 'ask' : verdict
      }
      case 'obsidian.write': return this.#settings.get('obsidian.autoWrite') ? 'allow' : 'ask'
      case 'git.commit':
      case 'mcp.call': return 'ask'
      case 'git.push': return this.#settings.get('permissions.git.push')
      default: return 'deny'
    }
  }

  #map = (r: any): Approval => ({
    id: r.id, projectId: r.project_id, taskId: r.task_id, action: r.action, title: r.title, details: parse<string[]>(r.details, []),
    risk: r.risk, status: r.status, createdAt: r.created_at, decidedAt: r.decided_at
  })

  get(id: string) {
    const row = this.#db.get<any>('SELECT * FROM approvals WHERE id=?', id)
    if (!row) throw new Error('Onay kaydı bulunamadı.')
    return this.#map(row)
  }
  pending(filter: { projectId?: string; taskId?: string } = {}) {
    return this.#db.all<any>("SELECT * FROM approvals WHERE status='pending' AND (? IS NULL OR project_id=?) AND (? IS NULL OR task_id=?) ORDER BY created_at",
      filter.projectId ?? null, filter.projectId ?? null, filter.taskId ?? null, filter.taskId ?? null).map(this.#map)
  }

  request(input: { projectId: string; taskId?: string | null; action: ActionKind; title: string; details: string[]; risk?: Approval['risk'] }) {
    const id = newId()
    this.#db.insert('approvals', {
      id, project_id: input.projectId, task_id: input.taskId ?? null, action: input.action, title: input.title,
      details: JSON.stringify(input.details), risk: input.risk ?? 'normal', status: 'pending', created_at: Date.now()
    })
    const approval = this.get(id)
    this.#bus.emit({ type: 'approval', approval })
    return approval
  }

  /** Çalışan aracın sorusu: karar verilene kadar bekler. `signal` düşerse onay da düşer. */
  ask(input: Parameters<Permissions['request']>[0], signal: AbortSignal) {
    const approval = this.request(input)
    const answer = new Promise<{ approved: boolean; always: boolean }>(resolve => {
      const expire = () => this.settle(approval.id, 'expired')
      this.#waiting.set(approval.id, result => { signal.removeEventListener('abort', expire); resolve(result) })
      if (signal.aborted) expire()
      else signal.addEventListener('abort', expire, { once: true })
    })
    return { approval, answer }
  }

  /** Aynı onay iki kez kullanılamaz. `always`: araç bu görevde yeniden sormaz. */
  settle(id: string, status: 'approved' | 'rejected' | 'expired', always = false) {
    const changed = this.#db.run("UPDATE approvals SET status=?, decided_at=? WHERE id=? AND status='pending'", status, Date.now(), id).changes
    if (!changed) throw new Error('Bu onay zaten sonuçlandı.')
    const approval = this.get(id)
    this.#bus.emit({ type: 'approval', approval })
    this.#waiting.get(id)?.({ approved: status === 'approved', always })
    this.#waiting.delete(id)
    return approval
  }
}

/** Sunucunun "yalnız okurum" beyanına ancak kullanıcı o sunucu için bunu seçtiyse güvenilir. */
export const mcpVerdict = (mode: 'ask' | 'read', readOnly: boolean | undefined): Verdict => (mode === 'read' && readOnly ? 'allow' : 'ask')

/** Komutu izin türüne ayırır. Emin olunamayan her şey yüksek riskli komuttur. */
export function classifyCommand(command: string): { action: ActionKind; risk: Approval['risk'] } {
  const c = command.trim().toLowerCase()
  const chained = /[;&|<>`\n]|\$\(/.test(c)
  if (/\bgit\b[^;&|]*\spush\b/.test(c)) return { action: 'git.push', risk: 'high' }
  if (/\b(npm|pnpm|yarn|bun)\s+(un|uninstall|remove|rm|r)\b|\bpip3?\s+uninstall\b|\bcargo\s+remove\b/.test(c)) return { action: 'package.remove', risk: chained ? 'high' : 'normal' }
  if (/\b(npm|pnpm|yarn|bun)\s+(i|install|add|ci)\b|\byarn\s*$|\bpip3?\s+install\b|\bcargo\s+(add|install)\b|\bgo\s+get\b|\b(winget|choco|scoop)\s+install\b/.test(c)) return { action: 'package.install', risk: chained || /\s-g\b|--global|winget|choco|scoop/.test(c) ? 'high' : 'normal' }
  const safe = /^((npm|pnpm|yarn|bun)(\s+run)?\s+(test|lint|build|check|typecheck|format)\b|npx\s+(tsc|vitest|jest|eslint)\b|node\s+--test\b|pytest\b|cargo\s+(test|check|build|clippy)\b|go\s+(test|vet|build)\b|dotnet\s+(test|build)\b|tsc\b)/.test(c)
  return { action: 'command.run', risk: safe && !chained ? 'normal' : 'high' }
}
