import http from 'node:http'

export interface LocalServer { url: string; title: string }
const common = [3000, 3001, 4173, 4200, 4321, 5000, 5173, 5174, 5500, 8000, 8080, 8081, 8888, 1420, 1313]

export const isLocalUrl = (value: string) => {
  try { const u = new URL(value); return /^https?:$/.test(u.protocol) && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname) && !u.username } catch { return false }
}

const probe = (port: number) => new Promise<LocalServer | null>(resolve => {
  const url = `http://localhost:${port}`
  const request = http.get(url, { timeout: 700, headers: { accept: 'text/html' } }, response => {
    if (!String(response.headers['content-type']).includes('text/html')) { response.destroy(); resolve(null); return }
    let html = ''
    response.setEncoding('utf8').on('data', chunk => { html += chunk; if (html.length > 60_000) response.destroy() })
    response.on('close', () => resolve({ url, title: html.match(/<title[^>]*>([^<]{1,80})/i)?.[1]?.trim() ?? '' }))
  })
  request.on('timeout', () => request.destroy())
  request.on('error', () => resolve(null))
})

/** Yaygın kapılar ve komut çıktılarında geçen yerel adresler. */
export async function findServers(outputs: string[]) {
  const mentioned = outputs.flatMap(o => [...o.matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d{2,5})/g)].map(m => Number(m[1])))
  const ports = [...new Set([...mentioned.reverse(), ...common])].filter(p => p > 0 && p < 65_536).slice(0, 40)
  return (await Promise.all(ports.map(probe))).filter((s): s is LocalServer => !!s)
}
