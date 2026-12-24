import { settingDefs, type SettingKey, type Settings } from '../../shared/constants/settings.ts'
import type { Db } from '../database/db.ts'
import type { Bus } from './bus.ts'

export class SettingsService {
  #values: Settings
  readonly #db: Db
  readonly #bus: Bus

  constructor(db: Db, bus: Bus) {
    this.#db = db
    this.#bus = bus
    this.#values = this.#load()
  }

  #load() {
    const values = Object.fromEntries(Object.entries(settingDefs).map(([k, d]) => [k, d.value])) as unknown as Settings
    for (const { key, value } of this.#db.all<{ key: string; value: string }>('SELECT key,value FROM settings')) {
      if (!Object.hasOwn(settingDefs, key)) continue
      // Eski veya elle bozulmuş değer varsayılana döner, uygulama açılmaya devam eder.
      try { Object.assign(values, { [key]: settingDefs[key as SettingKey].schema.parse(JSON.parse(value), key) }) } catch {}
    }
    return values
  }

  all() { return structuredClone(this.#values) }
  get<K extends SettingKey>(key: K): Settings[K] { return this.#values[key] }

  set<K extends SettingKey>(key: K, value: unknown) {
    const parsed = settingDefs[key].schema.parse(value, key)
    this.#db.run(
      'INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at',
      key, JSON.stringify(parsed), Date.now())
    Object.assign(this.#values, { [key]: parsed })
    this.#bus.emit({ type: 'settings' })
  }

  reset(prefix: string) {
    const keys = (Object.keys(settingDefs) as SettingKey[]).filter(k => !k.startsWith('ui.') && (k === prefix || k.startsWith(prefix + '.')))
    this.#db.tx(() => { for (const key of keys) this.#db.run('DELETE FROM settings WHERE key=?', key) })
    this.#values = this.#load()
    this.#bus.emit({ type: 'settings' })
  }
}
