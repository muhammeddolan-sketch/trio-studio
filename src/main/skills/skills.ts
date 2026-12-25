import fs from 'node:fs'
import path from 'node:path'
import type { Skill } from '../../shared/types/domain.ts'
import { isSecret, resolveInside } from '../projects/safety.ts'

const personal: [Skill['source'], string][] = [['claude', '.claude/skills'], ['agents', '.agents/skills'], ['codex', '.codex/skills'], ['gemini', '.gemini/skills']]
const inProject = ['.claude/skills', '.agents/skills']
const header = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/
const maxFile = 5_000_000

/** SKILL.md başlığındaki değerler. Düz, tırnaklı ve blok (> |) yazımı okur; iç içe alanlar tek satıra iner. */
export function readHeader(text: string) {
  const values: Record<string, string> = {}
  let key = ''
  for (const line of (text.match(header)?.[1] ?? '').split(/\r?\n/)) {
    const top = line.match(/^([\w-]+):\s*(.*)$/)
    if (top) { key = top[1]!; values[key] = /^[>|][+-]?\d?$/.test(top[2]!.trim()) ? '' : top[2]!.trim() }
    else if (key && line.trim()) values[key] = `${values[key]} ${line.trim()}`.trim()
  }
  for (const [k, v] of Object.entries(values)) values[k] = v.replace(/^(["'])(.*)\1$/, (_, quote, inner) => (quote === '"' ? inner.replaceAll('\\"', '"') : inner.replaceAll("''", "'")))
  return values
}

/** Üç aracın skill klasörlerini ve eklentilerini okur. Hiçbirine yazmaz. */
export class Skills {
  readonly #home: string
  constructor(home: string) { this.#home = home }

  /** Aynı adda ilk bulunan geçer. Kişisel klasörler öndedir: projedeki bir dosya onların yerine geçemez. */
  list(project: string | null, plugins: { name: string; dir: string }[] = []): Skill[] {
    const found = new Map<string, Skill>()
    const visit = (root: string, source: Skill['source'], depth: number, prefix = '') => {
      let entries: string[] = []
      try { entries = fs.readdirSync(root) } catch {}
      for (const entry of entries) {
        if (entry.startsWith('.') || entry === 'node_modules') continue
        const dir = path.join(root, entry)
        const name = prefix + entry
        let text: string
        try { text = fs.readFileSync(source === 'project' ? resolveInside(project!, path.relative(project!, path.join(dir, 'SKILL.md'))) : path.join(dir, 'SKILL.md'), 'utf8') }
        catch { if (depth) visit(dir, source, depth - 1, prefix); continue }
        if (found.has(name) || !/^[\w.:-]{1,128}$/.test(name)) continue
        const { description = '', 'disable-model-invocation': manual } = readHeader(text)
        found.set(name, { id: prefix ? name : dir, dir, name, description, source, manual: manual === 'true' })
      }
    }
    // Hesapla eşitlenen skill'ler iki klasör daha içeride durur.
    for (const [source, dir] of personal) visit(path.join(this.#home, dir), source, 2)
    if (project) for (const dir of inProject) visit(path.join(project, dir), 'project', 0)
    for (const plugin of plugins) visit(path.join(plugin.dir, 'skills'), 'plugin', 1, `${plugin.name}:`)
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  text(skill: Skill) { return fs.readFileSync(path.join(skill.dir, 'SKILL.md'), 'utf8').replace(header, '').trim() }

  /** Klasörü çalışma kopyasına taşır. Bağlantılar, gizli ve çok büyük dosyalar alınmaz. */
  async copy(skill: Skill, target: string) {
    const root = fs.realpathSync(skill.dir)
    await fs.promises.cp(root, target, {
      recursive: true,
      async filter(file) {
        const rel = path.relative(root, file).replaceAll('\\', '/')
        const stat = await fs.promises.lstat(file)
        return !rel || !(stat.isSymbolicLink() || stat.size > maxFile || isSecret(rel) || /(^|\/)(node_modules|\.git)$/.test(rel))
      }
    })
  }
}
