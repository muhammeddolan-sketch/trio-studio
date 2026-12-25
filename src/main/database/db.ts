import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { backup, DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'
import { migrations } from './migrations.ts'

export const newId = () => randomUUID().replaceAll('-', '').slice(0, 20)
export const parse = <T>(json: string | null | undefined, fallback: T): T => {
  try { return json ? (JSON.parse(json) as T) : fallback } catch { return fallback }
}

export class Db {
  readonly raw: DatabaseSync
  #statements = new Map<string, StatementSync>()
  #depth = 0

  constructor(file: string, options: { readOnly?: boolean } = {}) {
    this.raw = new DatabaseSync(file, { readOnly: options.readOnly ?? false, timeout: 5000 })
    try {
      if (!options.readOnly) this.raw.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL')
      this.raw.exec('PRAGMA foreign_keys=ON; PRAGMA temp_store=MEMORY')
    } catch (error) {
      this.raw.close()
      throw error
    }
  }

  #prepare(sql: string) {
    let statement = this.#statements.get(sql)
    if (!statement) this.#statements.set(sql, statement = this.raw.prepare(sql))
    return statement
  }

  all<T>(sql: string, ...params: SQLInputValue[]) { return this.#prepare(sql).all(...params) as T[] }
  get<T>(sql: string, ...params: SQLInputValue[]) { return this.#prepare(sql).get(...params) as T | undefined }
  run(sql: string, ...params: SQLInputValue[]) { return this.#prepare(sql).run(...params) }

  insert(table: string, row: Record<string, SQLInputValue>) {
    const keys = Object.keys(row)
    return Number(this.run(
      `INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`, ...Object.values(row)
    ).lastInsertRowid)
  }

  update(table: string, id: string, row: Record<string, SQLInputValue>) {
    const keys = Object.keys(row)
    if (keys.length) this.run(`UPDATE ${table} SET ${keys.map(k => `${k}=?`).join(',')} WHERE id=?`, ...Object.values(row), id)
  }

  tx<T>(fn: () => T): T {
    const name = `s${this.#depth}`
    const outer = this.#depth === 0
    this.raw.exec(outer ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${name}`)
    this.#depth++
    let result: T
    try {
      result = fn()
    } catch (error) {
      this.#depth--
      this.raw.exec(outer ? 'ROLLBACK' : `ROLLBACK TO ${name}; RELEASE ${name}`)
      throw error
    }
    this.#depth--
    this.raw.exec(outer ? 'COMMIT' : `RELEASE ${name}`)
    return result
  }

  close() {
    this.#statements.clear()
    this.raw.close()
  }
}

const backupDir = (dir: string) => path.join(dir, 'yedekler')
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-')

export function listBackups(dir: string) {
  try {
    return fs.readdirSync(backupDir(dir)).filter(n => /^trio-.*\.db$/.test(n)).sort().reverse()
      .map(name => ({ name, file: path.join(backupDir(dir), name), size: fs.statSync(path.join(backupDir(dir), name)).size }))
  } catch { return [] }
}

export async function createBackup(db: Db, dir: string, keep: number) {
  fs.mkdirSync(backupDir(dir), { recursive: true })
  const target = path.join(backupDir(dir), `trio-${stamp()}.db`)
  await backup(db.raw, target + '.tmp')
  fs.renameSync(target + '.tmp', target)
  for (const old of listBackups(dir).slice(keep)) fs.rmSync(old.file, { force: true })
  return target
}

function healthy(file: string) {
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(file)
    const row = db.prepare('PRAGMA quick_check(1)').get() as { quick_check: string }
    return row.quick_check === 'ok'
  } catch { return false } finally { try { db?.close() } catch {} }
}

export interface OpenResult {
  db: Db
  corruptFile: string | null
  /** Dönülen yedeğin alındığı an. */
  restoredAt: number | null
}

/** Bozuk dosyayı kenara alır, en yeni sağlam yedekten döner. Bozuk dosya silinmez. */
export function openDatabase(dir: string): OpenResult {
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'trio.db')
  let corruptFile: string | null = null
  let restoredAt: number | null = null
  if (fs.existsSync(file) && !healthy(file)) {
    corruptFile = path.join(dir, `trio-bozuk-${stamp()}.db`)
    fs.renameSync(file, corruptFile)
    for (const suffix of ['-wal', '-shm']) if (fs.existsSync(file + suffix)) fs.renameSync(file + suffix, corruptFile + suffix)
    const good = listBackups(dir).find(b => healthy(b.file))
    if (good) {
      fs.copyFileSync(good.file, file)
      restoredAt = fs.statSync(good.file).mtimeMs
    }
  }
  const db = new Db(file)
  const version = db.get<{ user_version: number }>('PRAGMA user_version')!.user_version
  const latest = migrations.at(-1)!.version
  if (version > latest) {
    db.close()
    throw new Error('Veritabanı daha yeni bir Trio Studio sürümüyle oluşturulmuş. O sürümü kullan veya bir yedekten dön.')
  }
  if (version > 0 && version < latest) {
    fs.mkdirSync(backupDir(dir), { recursive: true })
    db.raw.exec(`VACUUM INTO '${path.join(backupDir(dir), `trio-goc-oncesi-v${version}-${stamp()}.db`).replaceAll("'", "''")}'`)
  }
  for (const migration of migrations) {
    if (migration.version <= version) continue
    db.tx(() => {
      db.raw.exec(migration.sql)
      db.raw.exec(`PRAGMA user_version=${migration.version}`)
    })
  }
  return { db, corruptFile, restoredAt }
}
