import { spawn } from 'node:child_process'
import type { ProcessInfo } from '../../shared/types/domain.ts'
import { newId } from '../database/db.ts'
import { killTree, yieldCpu } from '../providers/process.ts'
import type { Bus } from './bus.ts'

const maxOutput = 200_000
// eslint-disable-next-line no-control-regex
const ansi = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g

/** Kullanıcının onayladığı komutlar. Buraya giden tek yol izin kapısından geçer. */
export class Processes {
  readonly #bus: Bus
  readonly #items = new Map<string, ProcessInfo>()
  readonly #pids = new Map<string, number>()
  constructor(bus: Bus) { this.#bus = bus }

  list(projectId: string) { return [...this.#items.values()].filter(p => p.projectId === projectId).sort((a, b) => b.startedAt - a.startedAt) }

  run(input: { projectId: string; taskId: string | null; command: string; cwd: string; timeoutMs?: number }) {
    const info: ProcessInfo = { id: newId(), projectId: input.projectId, taskId: input.taskId, command: input.command, startedAt: Date.now(), finishedAt: null, exitCode: null, output: '' }
    this.#items.set(info.id, info)
    const finished = this.list(input.projectId).filter(p => p.finishedAt)
    for (const old of finished.slice(30)) this.#items.delete(old.id)
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ELECTRON_|TRIO_)/.test(k)))
    const child = process.platform === 'win32'
      ? spawn('cmd.exe', ['/d', '/s', '/c', `"chcp 65001>nul & ${input.command}"`], { cwd: input.cwd, env, windowsHide: true, windowsVerbatimArguments: true })
      : spawn('/bin/sh', ['-c', input.command], { cwd: input.cwd, env })
    yieldCpu(child.pid)
    if (child.pid) this.#pids.set(info.id, child.pid)
    child.stdin.end()
    let timer: NodeJS.Timeout | undefined
    const push = () => { timer ??= setTimeout(() => { timer = undefined; this.#bus.emit({ type: 'process', process: { ...info } }) }, 120) }
    const append = (chunk: string) => { info.output = (info.output + chunk.replace(ansi, '')).slice(-maxOutput); push() }
    child.stdout.setEncoding('utf8').on('data', append)
    child.stderr.setEncoding('utf8').on('data', append)
    push()
    return { info, done: new Promise<ProcessInfo>(resolve => {
      const limit = input.timeoutMs ? setTimeout(() => { append('\nSüre aşıldı, komut durduruldu.\n'); this.stop(info.id) }, input.timeoutMs) : undefined
      let ended = false
      const finish = (code: number | null) => {
        if (ended) return
        ended = true
        clearTimeout(limit)
        clearTimeout(timer)
        this.#pids.delete(info.id)
        Object.assign(info, { finishedAt: Date.now(), exitCode: code ?? -1 })
        this.#bus.emit({ type: 'process', process: { ...info } })
        resolve(info)
      }
      child.on('error', error => { append(error.message); finish(-1) })
      child.on('close', finish)
      child.on('exit', code => setTimeout(() => finish(code), 2000))
    }) }
  }

  stop(id: string) { killTree(this.#pids.get(id)) }
  stopAll() { for (const id of this.#pids.keys()) this.stop(id) }
}
