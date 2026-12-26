import fs from 'node:fs/promises'
import path from 'node:path'
import ignore, { type Ignore } from 'ignore'
import { ignoredDirs, isSecret } from './safety.ts'

export interface Entry {
  path: string
  size: number
  mtimeMs: number
}

interface Rule { base: string; rules: Ignore }

const ignoredBy = (chain: Rule[], rel: string, dir: boolean) => {
  let result = false
  for (const { base, rules } of chain) {
    const local = base ? rel.slice(base.length + 1) : rel
    const r = rules.test(dir ? local + '/' : local)
    if (r.ignored) result = true
    else if (r.unignored) result = false
  }
  return result
}

/** Proje dosyalarını gezer. Üretilmiş klasör, gizli dosya, .gitignore ve bağlantılar dışarıda kalır. */
export async function walk(root: string, options: { excludes?: string[]; signal?: AbortSignal } = {}) {
  const entries: Entry[] = []
  const secrets: string[] = []
  const own: Rule[] = options.excludes?.length ? [{ base: '', rules: ignore().add(options.excludes) }] : []

  const visit = async (dir: string, chain: Rule[]): Promise<void> => {
    options.signal?.throwIfAborted()
    const items = await fs.readdir(path.join(root, dir), { withFileTypes: true }).catch(() => [])
    // Derleyicinin kendi önbellek işareti: adı `target` olmayan Rust çıktısı da böyle tanınır.
    if (dir && items.some(i => i.name === 'CACHEDIR.TAG')) return
    // PostgreSQL veri klasörü: binlerce ikili dosya, sunucu çalışırken durmadan değişir.
    if (items.some(i => i.name === 'PG_VERSION')) return
    // Test ve ölçüm araçlarının bıraktığı Chromium tarayıcı profili: binlerce dosya ve oturum anahtarı taşır.
    if (dir && ['Local State', 'Default'].every(name => items.some(i => i.name === name))) return
    if (items.some(i => i.name === '.gitignore' && i.isFile())) {
      const text = await fs.readFile(path.join(root, dir, '.gitignore'), 'utf8').catch(() => '')
      chain = [...chain, { base: dir, rules: ignore().add(text) }]
    }
    const files: string[] = []
    const dirs: string[] = []
    for (const item of items) {
      const rel = dir ? `${dir}/${item.name}` : item.name
      if (item.isSymbolicLink()) continue
      if (item.isDirectory()) {
        if (!ignoredDirs.has(item.name.toLowerCase()) && !ignoredBy(chain, rel, true) && !ignoredBy(own, rel, true)) dirs.push(rel)
      } else if (item.isFile() && !/^\.trio-\w+\.tmp$/.test(item.name)) {
        if (isSecret(rel)) secrets.push(rel)
        else if (!ignoredBy(chain, rel, false) && !ignoredBy(own, rel, false)) files.push(rel)
      }
    }
    const stats = await Promise.all(files.map(rel => fs.stat(path.join(root, rel)).catch(() => null)))
    files.forEach((rel, i) => {
      const stat = stats[i]
      if (!stat || stat.nlink > 1) return
      entries.push({ path: rel, size: stat.size, mtimeMs: stat.mtimeMs })
    })
    for (let i = 0; i < dirs.length; i += 8) await Promise.all(dirs.slice(i, i + 8).map(d => visit(d, chain)))
  }
  const initial: Rule[] = []
  const git = path.join(root, '.git')
  const info = path.join(git, 'info')
  const exclude = path.join(info, 'exclude')
  const stat = (file: string) => fs.lstat(file).catch(error => {
    if (error.code !== 'ENOENT') throw error
    return null
  })
  if ((await stat(git))?.isDirectory() && (await stat(info))?.isDirectory()) {
    const file = await stat(exclude)
    if (file?.isFile() && file.nlink === 1) {
      initial.push({ base: '', rules: ignore().add(await fs.readFile(exclude, 'utf8')) })
    }
  }
  await visit('', initial)
  entries.sort((a, b) => (a.path < b.path ? -1 : 1))
  return { entries, secrets }
}
