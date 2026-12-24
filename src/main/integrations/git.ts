import { execFile } from 'node:child_process'
import path from 'node:path'
import { normalizeRel } from '../projects/safety.ts'

export interface GitFile { path: string; code: 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked' | 'conflict'; staged: boolean }
export interface GitStatus { repo: boolean; branch: string | null; upstream: string | null; ahead: number; behind: number; files: GitFile[] }
export interface GitCommit { hash: string; author: string; at: number; subject: string }

/** Depo ayarındaki dış programlar (fsmonitor, diff aracı) çalıştırılmaz; ağ parolası sorulmaz. */
function git(root: string, args: string[], timeout = 20_000) {
  return new Promise<string>((resolve, reject) => {
    execFile('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', '-c', 'color.ui=false', ...args], {
      cwd: root, windowsHide: true, timeout, maxBuffer: 20_000_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C.UTF-8' }
    }, (error, stdout, stderr) => (error ? reject(new Error((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'Git kurulu değil.' : stderr.trim().slice(0, 600) || error.message)) : resolve(stdout)))
  })
}

const letter: Record<string, GitFile['code']> = { A: 'added', M: 'modified', T: 'modified', D: 'deleted', R: 'renamed', C: 'added' }

export function parseStatus(text: string): GitStatus {
  const status: GitStatus = { repo: true, branch: null, upstream: null, ahead: 0, behind: 0, files: [] }
  const parts = text.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const line = parts[i]!
    if (line.startsWith('# branch.head ')) status.branch = line.slice(14)
    else if (line.startsWith('# branch.upstream ')) status.upstream = line.slice(18)
    else if (line.startsWith('# branch.ab ')) { const m = line.match(/\+(\d+) -(\d+)/); status.ahead = Number(m?.[1]); status.behind = Number(m?.[2]) }
    else if (line[0] === '1' || line[0] === '2') {
      const xy = line.slice(2, 4)
      const file = line.split(' ').slice(line[0] === '1' ? 8 : 9).join(' ')
      status.files.push({ path: file, code: letter[xy[0] !== '.' ? xy[0]! : xy[1]!] ?? 'modified', staged: xy[0] !== '.' })
      if (line[0] === '2') i++
    } else if (line[0] === 'u') status.files.push({ path: line.split(' ').slice(10).join(' '), code: 'conflict', staged: false })
    else if (line[0] === '?') status.files.push({ path: line.slice(2), code: 'untracked', staged: false })
  }
  return status
}

export const Git = {
  async status(root: string): Promise<GitStatus> {
    const none: GitStatus = { repo: false, branch: null, upstream: null, ahead: 0, behind: 0, files: [] }
    const top = await git(root, ['rev-parse', '--show-toplevel']).catch((error: Error) => { if (/kurulu değil/.test(error.message)) throw error; return '' })
    // Üst klasörün deposu projeye ait değildir; onun dosyaları burada gösterilmez.
    if (!top || path.resolve(top.trim()).toLowerCase() !== path.resolve(root).toLowerCase()) return none
    return parseStatus(await git(root, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']))
  },
  async diff(root: string, rel: string) {
    const file = normalizeRel(rel)
    const flags = ['diff', '--no-ext-diff', '--no-textconv']
    const tracked = await git(root, ['ls-files', '--', file])
    if (tracked) return (await git(root, [...flags, 'HEAD', '--', file]).catch(() => git(root, [...flags, '--cached', '--', file]))).slice(0, 400_000)
    return git(root, [...flags, '--no-index', '--', process.platform === 'win32' ? 'NUL' : '/dev/null', file]).catch(() => '')
  },
  async log(root: string, limit = 30): Promise<GitCommit[]> {
    const text = await git(root, ['log', `-${limit}`, '--format=%h%x1f%an%x1f%at%x1f%s%x1e']).catch(() => '')
    return text.split('\x1e').map(l => l.trim()).filter(Boolean).map(l => { const [hash, author, at, subject] = l.split('\x1f'); return { hash: hash!, author: author!, at: Number(at) * 1000, subject: subject! } })
  },
  async commit(root: string, files: string[], message: string) {
    if (!message.trim()) throw new Error('Commit mesajı yaz.')
    const paths = files.map(normalizeRel)
    if (!paths.length) throw new Error('En az bir dosya seç.')
    if ((await Git.status(root)).files.some(f => f.code === 'conflict')) throw new Error('Çakışan dosyalar var. Önce onları çöz.')
    await git(root, ['add', '-A', '--', ...paths])
    await git(root, ['commit', '-m', message.trim(), '--', ...paths], 120_000)
  },
  push: (root: string) => git(root, ['push'], 180_000)
}
