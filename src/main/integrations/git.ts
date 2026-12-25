import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { parsePatch } from 'diff'
import { isSecret, normalizeRel } from '../projects/safety.ts'

export interface GitFile { path: string; from?: string; code: 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked' | 'conflict'; staged: boolean; secret: boolean }
export interface GitStatus {
  repo: boolean; branch: string | null; upstream: string | null; ahead: number; behind: number; files: GitFile[]
  /** Push nereye gider: izlenen dal, yoksa ilk uzak depoda aynı adlı yeni dal. */
  target: string | null
  merging: boolean
}
export interface GitCommit { hash: string; author: string; at: number; subject: string }

/** Depo ayarındaki dış programlar (fsmonitor, diff aracı) çalıştırılmaz; ağ parolası sorulmaz. */
export function git(root: string, args: string[], { timeout = 20_000, alsoOk, input }: { timeout?: number; alsoOk?: number; input?: string } = {}) {
  return new Promise<string>((resolve, reject) => {
    const child = execFile('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', '-c', 'color.ui=false', ...args], {
      cwd: root, windowsHide: true, timeout, maxBuffer: 20_000_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C.UTF-8' }
    }, (error, stdout, stderr) => (error && error.code !== alsoOk ? reject(new Error((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'Git kurulu değil.' : stderr.trim().slice(0, 600) || error.message)) : resolve(stdout)))
    // Girdiyi okumadan çıkan git'in hatası yukarıda söylenir.
    child.stdin!.on('error', () => {}).end(input)
  })
}
/** Addaki [ ] * ? kalıp sayılmaz. */
const literal = (file: string) => `:(literal)${file}`
/** Yollar girdiden gider: binlercesi Windows komut satırına sığmaz. */
const withPaths = (root: string, args: string[], paths: string[]) => git(root, [...args, '--pathspec-from-file=-', '--pathspec-file-nul'], { timeout: 120_000, input: paths.map(literal).join('\0') })

const letter: Record<string, GitFile['code']> = { A: 'added', M: 'modified', T: 'modified', D: 'deleted', R: 'renamed', C: 'added' }

export function parseStatus(text: string): GitStatus {
  const status: GitStatus = { repo: true, branch: null, upstream: null, ahead: 0, behind: 0, files: [], target: null, merging: false }
  const add = (path: string, code: GitFile['code'], staged: boolean, from?: string) => status.files.push({ path, code, staged, secret: isSecret(path), ...(from && { from }) })
  const parts = text.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const line = parts[i]!
    if (line.startsWith('# branch.head ')) status.branch = line.slice(14) === '(detached)' ? null : line.slice(14)
    else if (line.startsWith('# branch.upstream ')) status.upstream = line.slice(18)
    else if (line.startsWith('# branch.ab ')) { const m = line.match(/\+(\d+) -(\d+)/); status.ahead = Number(m?.[1]); status.behind = Number(m?.[2]) }
    else if (line[0] === '1' || line[0] === '2') {
      const xy = line.slice(2, 4)
      const file = line.split(' ').slice(line[0] === '1' ? 8 : 9).join(' ')
      add(file, letter[xy[0] !== '.' ? xy[0]! : xy[1]!] ?? 'modified', xy[0] !== '.', line[0] === '2' ? parts[++i] : undefined)
    } else if (line[0] === 'u') add(line.split(' ').slice(10).join(' '), 'conflict', false)
    // Sonu / olan satır iç içe bir depodur; buradan commit edilmez.
    else if (line[0] === '?' && !line.endsWith('/')) add(line.slice(2), 'untracked', false)
  }
  return status
}
const read = async (root: string) => parseStatus(await git(root, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']))
const remoteOf = async (root: string) => { const all = (await git(root, ['remote'])).split('\n').filter(Boolean); return all.includes('origin') ? 'origin' : all[0] ?? null }

export const Git = {
  async branches(root: string) {
    if (!(await Git.status(root)).repo) throw new Error('Proje bir Git deposu değil.')
    return (await git(root, ['for-each-ref', '--format=%(refname:strip=2)', 'refs/heads'])).split(/\r?\n/).filter(Boolean)
  },
  async status(root: string): Promise<GitStatus> {
    const none: GitStatus = { repo: false, branch: null, upstream: null, ahead: 0, behind: 0, files: [], target: null, merging: false }
    const top = await git(root, ['rev-parse', '--show-toplevel']).catch((error: Error) => { if (/kurulu değil/.test(error.message)) throw error; return '' })
    // Üst klasörün deposu projeye ait değildir; onun dosyaları burada gösterilmez.
    if (!top || path.resolve(top.trim()).toLowerCase() !== path.resolve(root).toLowerCase()) return none
    const status = await read(root)
    const remote = status.upstream || !status.branch ? null : await remoteOf(root)
    return { ...status, target: status.upstream ?? (remote && `${remote}/${status.branch}`), merging: await git(root, ['rev-parse', '-q', '--verify', 'MERGE_HEAD']).then(() => true, () => false) }
  },
  async diff(root: string, rel: string) {
    const file = normalizeRel(rel)
    const { code, from, secret } = (await read(root)).files.find(f => f.path === file) ?? {}
    if (!code) throw new Error('Bu dosyada artık değişiklik yok.')
    if (secret || (from && isSecret(from))) throw new Error('Gizli dosyanın içeriği gösterilmez.')
    const flags = ['diff', '--no-ext-diff', '--no-textconv']
    const text = code !== 'untracked' ? await git(root, [...flags, '-M', 'HEAD', '--', literal(file), ...(from ? [literal(from)] : [])]).catch(() => git(root, [...flags, '--cached', '--', literal(file)]))
      // Farklı dosyada 1 ile çıkar; hata değildir.
      : await git(root, [...flags, '--no-index', '--', process.platform === 'win32' ? 'NUL' : '/dev/null', file], { alsoOk: 1 })
    if (text.length > 400_000) throw new Error('Fark çok büyük, burada gösterilmiyor.')
    return { binary: /^Binary files /m.test(text), hunks: parsePatch(text)[0]?.hunks ?? [] }
  },
  async log(root: string, limit = 30): Promise<GitCommit[]> {
    const text = await git(root, ['log', `-${limit}`, '--format=%h%x1f%an%x1f%at%x1f%s%x1e']).catch(() => '')
    return text.split('\x1e').map(l => l.trim()).filter(Boolean).map(l => { const [hash, author, at, subject] = l.split('\x1f'); return { hash: hash!, author: author!, at: Number(at) * 1000, subject: subject! } })
  },
  async commit(root: string, files: string[], message: string) {
    if (!message.trim()) throw new Error('Commit mesajı yaz.')
    const paths = files.map(normalizeRel)
    if (!paths.length) throw new Error('En az bir dosya seç.')
    const { files: changed, merging } = await Git.status(root)
    if (changed.some(f => f.code === 'conflict')) throw new Error('Çakışan dosyalar var. Önce onları çöz.')
    // Silinmesi zaten hazırlanmış dosya ne diskte ne dizinde vardır; add onu bulamaz.
    const toAdd = paths.filter(p => !changed.some(f => f.path === p && f.code === 'deleted' && f.staged))
    if (toAdd.length) await withPaths(root, ['add', '-A'], toAdd)
    // Adı değişen dosyanın eski yolu da aynı commit'e girer. Birleştirme commit'i bölünemez; hazırlanmış her dosyayı kapsar.
    const all = [...paths, ...changed.flatMap(f => (f.from && paths.includes(f.path) ? [f.from] : []))]
    const args = ['commit', '-m', message.trim()]
    await (merging ? git(root, args, { timeout: 120_000 }) : withPaths(root, args, all))
  },
  /** Kullanıcı çakışmayı elle çözdü. */
  async resolve(root: string, rel: string) {
    const file = normalizeRel(rel)
    const full = path.join(root, file)
    if (fs.existsSync(full) && /^(<{7}|>{7}) /m.test(fs.readFileSync(full, 'utf8'))) throw new Error('Dosyada çakışma işaretleri (<<<<<<<, >>>>>>>) duruyor.')
    await git(root, ['add', '-A', '--', literal(file)])
  },
  async push(root: string) {
    const { upstream, target, branch } = await Git.status(root)
    if (!target) throw new Error('Uzak depo tanımlı değil.')
    try { await git(root, upstream ? ['push'] : ['push', '-u', (await remoteOf(root))!, branch!], { timeout: 180_000 }) } catch (error) {
      throw /non-fast-forward|fetch first/.test((error as Error).message) ? new Error('Uzak dalda sende olmayan commitler var. Önce terminalde git pull çalıştır.') : error
    }
  }
}
