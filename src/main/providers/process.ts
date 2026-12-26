import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import { constants, setPriority, tmpdir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import type { Writable } from 'node:stream'
import { ProviderError, type Command, type Dialog, type ErrorCode, type RunRequest } from './types.ts'

// Uygulamanın ve onu açan oturumun kendi değişkenleri araca hiç geçmez.
const internal = /^(ELECTRON_|TRIO_|CLAUDECODE$|CLAUDE_PID$|CLAUDE_CODE_(CHILD|ENTRYPOINT|MESSAGING|SESSION|STARTER))|^NODE_OPTIONS$/i
// Anahtarlar yalnız kullanıcı ayardan açarsa geçer: yoksa istek abonelik yerine ücretli API'ye kayabilir.
const keys = /^(CLAUDE_CODE|ANTHROPIC|OPENAI|AZURE_OPENAI|AWS_BEARER_TOKEN)|_API_KEY$|^(GOOGLE_APPLICATION_CREDENTIALS|GOOGLE_GENAI_USE_VERTEXAI)$/i

export function cleanEnv(source = process.env, apiKeys = false) {
  return Object.fromEntries(Object.entries(source).filter(([key]) => !internal.test(key) && (apiKeys || !keys.test(key)))) as NodeJS.ProcessEnv
}

export function killTree(pid: number | undefined) {
  if (!pid) return
  if (process.platform === 'win32') execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {})
  else try { process.kill(pid, 'SIGKILL') } catch {}
}

/** Derleme ve testler bütün çekirdekleri doldurabilir; bilgisayar o sırada donmasın. Windows'ta alt süreçler de bu önceliği alır. */
export function yieldCpu(pid: number | undefined) {
  if (pid) try { setPriority(pid, constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* Süreç çoktan kapandı. */ }
}

export interface RunOptions {
  cwd?: string
  input?: string
  /** Yanıt gelene kadar stdin açık kalır; onLine kapatır. */
  keepOpen?: boolean
  signal?: AbortSignal
  timeoutMs: number
  onLine?: (line: string, stdin: Writable) => void
  /** Temizlenmiş ortama eklenir. */
  env?: Record<string, string>
  /** Doğruyken süre işlemez: kullanıcı kararı beklenirken araç zaman aşımına uğramaz. */
  paused?: () => boolean
}

/** Aracı çalıştırır. İptal ve süre aşımında bütün süreç ağacını kapatır. */
export function runProcess(command: Command, args: string[], options: RunOptions) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    if (options.signal?.aborted) return reject(new ProviderError('cancelled', 'İptal edildi.'))
    const child = spawn(command.file, [...command.prefix, ...args], {
      cwd: options.cwd ?? tmpdir(), env: { ...cleanEnv(process.env, command.apiKeys), ...options.env }, windowsHide: true
    })
    yieldCpu(child.pid)
    let stdout = ''
    let stderr = ''
    let settled = false
    let failure: ProviderError | null = null
    const stop = (error: ProviderError) => { failure ??= error; killTree(child.pid) }
    const tick = Math.min(1000, options.timeoutMs)
    let left = options.timeoutMs
    const timer = setInterval(() => { if (!options.paused?.() && (left -= tick) <= 0) stop(new ProviderError('timeout', 'Süre aşıldı.')) }, tick)
    const abort = () => stop(new ProviderError('cancelled', 'İptal edildi.'))
    options.signal?.addEventListener('abort', abort, { once: true })
    const settle = (code: number | null, error?: ProviderError) => {
      if (settled) return
      settled = true
      clearInterval(timer)
      options.signal?.removeEventListener('abort', abort)
      if (error ?? failure) reject(error ?? failure)
      else resolve({ code, stdout, stderr })
    }
    child.on('error', (error: NodeJS.ErrnoException) => settle(null, error.code === 'ENOENT'
      ? new ProviderError('missing', 'Araç bulunamadı.')
      : new ProviderError('unknown', error.message)))
    child.stdin.on('error', () => {})
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-4000) })
    if (options.onLine) createInterface({ input: child.stdout }).on('line', line => { if (!settled && !failure) options.onLine!(line, child.stdin) })
    else child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk })
    child.on('close', code => settle(code))
    // Boruyu açık tutan yetim bir alt süreç "close" olayını sonsuza dek bekletmesin.
    child.on('exit', code => setTimeout(() => settle(code), 3000))
    if (options.input !== undefined) child.stdin.write(options.input)
    if (!options.keepOpen) child.stdin.end()
  })
}

export function classify(message: string): ErrorCode {
  if (/usage limit|session limit|weekly limit|rate.?limit|quota|limit (reached|exceeded)|hit your .*limit|too many requests|\b429\b|RESOURCE_EXHAUSTED/i.test(message)) return 'quota'
  if (/not logged in|log ?in|sign ?in|unauthori[sz]ed|authenticat|\b401\b|\b403\b|invalid_grant|token.*expired/i.test(message)) return 'auth'
  if (/ENOTFOUND|ECONN|EAI_AGAIN|ETIMEDOUT|network|fetch failed|getaddrinfo|dns|offline|socket|overloaded|\b50[234]\b|stream disconnected|error sending request/i.test(message)) return 'network'
  return 'unknown'
}

const explain: Partial<Record<ErrorCode, string>> = {
  quota: 'Kullanım limiti doldu.',
  auth: 'Oturum açık değil. Aracı terminalde bir kez açıp giriş yap.',
  network: 'Bağlantı kurulamadı. İnternetini kontrol et.'
}

export function toError(message: string) {
  const code = classify(message)
  const detail = message.replace(/\s+/g, ' ').trim().slice(0, 400)
  return new ProviderError(code, explain[code] ? `${explain[code]} (${detail})` : detail || 'Yanıt alınamadı.')
}

/** Her satırı JSON olan çıktı; araya karışan düz satırlar atlanır. */
export const jsonLines = (push: Dialog['push']): RunOptions['onLine'] => (line, stdin) => {
  let event: unknown
  try { event = JSON.parse(line) } catch { return }
  if (event && typeof event === 'object') push(event, stdin)
}

export async function runDecoded(command: Command, args: string[], options: Omit<RunOptions, 'onLine'>, decoder: Dialog) {
  const { code, stderr } = await runProcess(command, args, { ...options, onLine: jsonLines(decoder.push) })
  const { error, ...result } = decoder.finish()
  if (error) throw toError(error)
  if (!result.text.trim()) throw code === 0 ? new ProviderError('output', 'Araç boş yanıt döndürdü.') : toError(stderr || `Araç ${code} koduyla kapandı.`)
  return result
}

/** MCP geçidinin anahtarı süreç listesinde görünmesin diye ortamdan verilir. */
export const bridged = ({ mcp }: Pick<RunRequest, 'mcp'>) => (mcp ? { env: { TRIO_MCP: mcp.token }, paused: mcp.waiting } : {})

export const readJson = (file: string): any => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return {} } }

export const relativeTo = (cwd: string, target: unknown) => {
  if (typeof target !== 'string' || !target) return ''
  const rel = path.isAbsolute(target) ? path.relative(cwd, target) : target
  return rel.replaceAll('\\', '/') || '.'
}
