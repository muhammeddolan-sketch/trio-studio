import fs from 'node:fs'
import path from 'node:path'
import { isSecret } from '../projects/safety.ts'

export interface RemoteSkill { path: string; name: string }
interface Entry { path: string; mode: string; type: string; size?: number }

const maxFiles = 300
const maxBytes = 20_000_000

/** Yalnız github.com adresi kabul edilir: depo kökü, bir klasör veya SKILL.md dosyası. */
export function parseGithub(url: string) {
  const [, owner, repo, ref = 'HEAD', inside = ''] = url.trim().match(/^(?:https:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/?#]+)(?:\/([^?#]*))?)?\/?(?:[?#].*)?$/) ?? []
  if (!owner || !repo) throw new Error('GitHub bağlantısı "https://github.com/kişi/depo" biçiminde olmalı.')
  return { owner, repo, ref, inside: decodeURIComponent(inside).replace(/(^|\/)SKILL\.md$/i, '').replace(/\/$/, '') }
}

async function get(url: string) {
  const response = await fetch(url, { headers: { 'user-agent': 'trio-studio' }, signal: AbortSignal.timeout(30_000) }).catch(() => { throw new Error('GitHub\'a ulaşılamadı. Bağlantını denetle.') })
  if (response.status === 404) throw new Error('Depo bulunamadı. Gizli depolar desteklenmez.')
  if (response.status === 403 || response.status === 429) throw new Error('GitHub geçici olarak sınır koydu. Bir süre sonra yeniden dene.')
  if (!response.ok) throw new Error(`GitHub ${response.status} yanıtı verdi.`)
  return response
}

async function tree(url: string) {
  const at = parseGithub(url)
  const { tree: entries, truncated } = await (await get(`https://api.github.com/repos/${at.owner}/${at.repo}/git/trees/${encodeURIComponent(at.ref)}?recursive=1`)).json() as { tree: Entry[]; truncated: boolean }
  if (truncated) throw new Error('Depo çok büyük. Bilgisayarına indirip klasörden ekle.')
  return { ...at, entries }
}

export async function findSkills(url: string): Promise<RemoteSkill[]> {
  const { repo, inside, entries } = await tree(url)
  return entries.filter(e => e.type === 'blob' && /(^|\/)SKILL\.md$/.test(e.path) && (!inside || e.path.startsWith(`${inside}/`)))
    .map(e => { const dir = path.posix.dirname(e.path); return { path: dir, name: dir === '.' ? repo : path.posix.basename(dir) } })
}

/** Skill'in dosyalarını `target` klasörüne indirir. Hiçbiri çalıştırılmaz. */
export async function downloadSkill(url: string, dir: string, target: string) {
  const { owner, repo, ref, entries } = await tree(url)
  const prefix = dir === '.' ? '' : `${dir}/`
  // Sembolik bağ (120000) ve gizli dosya alınmaz.
  const files = entries.filter(e => e.type === 'blob' && e.mode !== '120000' && e.path.startsWith(prefix) && !isSecret(e.path))
  if (!files.some(f => f.path === `${prefix}SKILL.md`)) throw new Error('Bu klasörde SKILL.md yok.')
  if (files.length > maxFiles || files.reduce((sum, f) => sum + (f.size ?? 0), 0) > maxBytes) throw new Error('Skill çok büyük. Bilgisayarına indirip klasörden ekle.')
  for (let i = 0; i < files.length; i += 8) await Promise.all(files.slice(i, i + 8).map(async f => {
    const file = path.resolve(target, f.path.slice(prefix.length))
    if (!file.startsWith(path.resolve(target) + path.sep)) throw new Error('Depoda geçersiz dosya yolu var.')
    const response = await get(`https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(ref)}/${f.path.split('/').map(encodeURIComponent).join('/')}`)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()))
  }))
}
