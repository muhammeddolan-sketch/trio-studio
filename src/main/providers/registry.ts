import fs from 'node:fs'
import path from 'node:path'
import type { ModelInfo, ProviderId, ProviderInfo, QuotaRow, QuotaState } from '../../shared/types/domain.ts'
import { providerIds, providerNames } from '../../shared/constants/settings.ts'
import type { Db } from '../database/db.ts'
import type { Bus } from '../services/bus.ts'
import type { SettingsService } from '../services/settings.ts'
import { antigravity } from './antigravity.ts'
import { claude } from './claude.ts'
import { codex } from './codex.ts'
import { runProcess } from './process.ts'
import { ProviderError, type Adapter, type Command, type Plugin, type RunEvent, type RunRequest } from './types.ts'

const adapters: Record<ProviderId, Adapter> = { claude, codex, antigravity }

/** Bilinen kurulum yerinde yoksa PATH'e bakar. npm'in .cmd sarmalayıcısı kabuk istediği için aranmaz. */
function locate(id: ProviderId) {
  const known = adapters[id].defaultPath()
  const dirs = fs.existsSync(known) ? [] : (process.env.PATH ?? '').split(path.delimiter)
  return dirs.filter(Boolean).map(dir => path.join(dir, path.basename(known))).find(file => fs.existsSync(file)) ?? known
}

export class Providers {
  readonly #db: Db
  readonly #bus: Bus
  readonly #settings: SettingsService
  readonly #fake: Command | null
  readonly #quota = new Map<ProviderId, QuotaState>()
  readonly #models = new Map<ProviderId, ModelInfo[]>()
  readonly #versions = new Map<ProviderId, string>()
  #plugins: Promise<Record<ProviderId, Plugin[]>> | null = null
  /** Son bilinen eklentiler; ilk sorgu bitene kadar boştur. */
  knownPlugins: Plugin[] = []
  #timer: NodeJS.Timeout | undefined

  constructor(db: Db, bus: Bus, settings: SettingsService, fake: Command | null = null) {
    this.#db = db
    this.#bus = bus
    this.#settings = settings
    this.#fake = fake
    for (const id of providerIds) this.#quota.set(id, this.#restore(id))
  }

  #restore(provider: ProviderId): QuotaState {
    const last = this.#db.get<{ taken_at: number }>('SELECT max(taken_at) taken_at FROM quota_snapshots WHERE provider=?', provider)?.taken_at ?? null
    const rows = last ? this.#db.all<any>('SELECT * FROM quota_snapshots WHERE provider=? AND taken_at=? ORDER BY id', provider, last) : []
    return {
      provider, status: rows.length ? 'ready' : 'idle', updatedAt: last, error: null,
      rows: rows.map(r => ({ group: r.quota_group, label: r.label, window: r.quota_window, left: r.left_percent, resetAt: r.reset_at }))
    }
  }

  command(id: ProviderId): Command | null {
    const apiKeys = this.#settings.get('providers.apiKeys')
    if (this.#fake) return { file: this.#fake.file, prefix: [...this.#fake.prefix, id], apiKeys }
    const file = this.#settings.get(`providers.${id}.path`) ?? locate(id)
    return fs.existsSync(file) ? { file, prefix: [], apiKeys } : null
  }

  usable(id: ProviderId) { return this.#settings.get(`providers.${id}.enabled`) && !!this.command(id) }
  hasFiles(id: ProviderId) { return adapters[id].files }
  async servers(id: ProviderId, home: string, project: string | null) { return adapters[id].servers(this.command(id), home, project, (await this.plugins())[id]) }
  /** Araca sormak 1-2 saniye sürüyor. Yanıt saklanır; açılış ve "yeniden tara" tazeler. */
  plugins() {
    return this.#plugins ??= Promise.all(providerIds.map(async id => {
      const command = this.command(id)
      return [id, command && await adapters[id].plugins?.(command).catch(() => []) || []] as const
    })).then(found => {
      this.knownPlugins = found.flatMap(([, list]) => list)
      return Object.fromEntries(found) as Record<ProviderId, Plugin[]>
    })
  }
  /** Birkaç saniye sürer, kota harcamaz. */
  async connectors() {
    const command = this.command('claude')
    return command ? adapters.claude.connectors!(command) : []
  }
  quotas() { return providerIds.map(id => this.#quota.get(id)!) }

  list(): ProviderInfo[] {
    return providerIds.map(id => {
      const command = this.command(id)
      return {
        id, name: providerNames[id], installed: !!command, enabled: this.#settings.get(`providers.${id}.enabled`),
        path: command?.file ?? null, version: this.#versions.get(id) ?? null, models: this.#models.get(id) ?? [], files: adapters[id].files
      }
    })
  }

  async discover() {
    this.#plugins = null
    await Promise.all([this.plugins(), ...providerIds.map(async id => {
      const command = this.command(id)
      if (!command) return
      const [version, models] = await Promise.allSettled([
        runProcess(command, ['--version'], { timeoutMs: 20_000 }), adapters[id].models(command)
      ])
      if (version.status === 'fulfilled') this.#versions.set(id, version.value.stdout.match(/\d+\.\d+\.\d+/)?.[0] ?? '')
      if (models.status === 'fulfilled') this.#models.set(id, models.value)
    })])
    this.#bus.emit({ type: 'providers' })
  }

  #setQuota(state: QuotaState) {
    this.#quota.set(state.provider, state)
    this.#bus.emit({ type: 'quota', quota: state })
  }

  #store(provider: ProviderId, rows: QuotaRow[]) {
    const now = Date.now()
    this.#db.tx(() => {
      for (const row of rows) this.#db.insert('quota_snapshots', {
        provider, quota_group: row.group, label: row.label, quota_window: row.window, left_percent: row.left, reset_at: row.resetAt, taken_at: now
      })
      this.#db.run('DELETE FROM quota_snapshots WHERE taken_at<?', now - 14 * 86_400_000)
    })
    this.#setQuota({ provider, status: 'ready', rows, updatedAt: now, error: null })
  }

  async refreshQuota(only?: ProviderId, minAgeMs = 15_000) {
    await Promise.all(providerIds.filter(id => !only || id === only).map(async id => {
      const current = this.#quota.get(id)!
      const command = this.command(id)
      if (!command || current.status === 'loading' || (current.updatedAt && current.status === 'ready' && Date.now() - current.updatedAt < minAgeMs)) return
      this.#setQuota({ ...current, status: 'loading' })
      try {
        const rows = await adapters[id].quota(command)
        if (!rows.length || rows.some(r => !Number.isFinite(r.left) || r.left < 0 || r.left > 100)) throw new Error('Kota verisi okunamadı.')
        this.#store(id, rows)
      } catch (error) {
        this.#setQuota({ ...current, status: 'error', error: (error as Error).message })
      }
    }))
  }

  start() {
    void this.discover()
    void this.refreshQuota()
    const schedule = () => {
      this.#timer = setTimeout(() => { void this.refreshQuota(); schedule() }, this.#settings.get('quota.refreshMinutes') * 60_000)
      this.#timer.unref()
    }
    schedule()
  }
  stop() { clearTimeout(this.#timer) }

  async run(id: ProviderId, request: RunRequest, emit: (event: RunEvent) => void) {
    const command = this.command(id)
    if (!command) throw new ProviderError('missing', `${providerNames[id]} kurulu değil.`)
    try {
      return await adapters[id].run(command, request, event => {
        // Araç çalışırken bildirdiği limit, ayrı bir sorgu harcamadan göstergeyi günceller.
        if (event.type === 'quota') {
          const extra = this.#quota.get(id)!.rows.filter(old => !event.rows.some(r => r.group === old.group && r.label === old.label))
          this.#store(id, [...event.rows, ...extra])
        }
        emit(event)
      })
    } catch (error) {
      if (error instanceof ProviderError && error.code === 'quota') void this.refreshQuota(id, 0)
      throw error
    }
  }
}
