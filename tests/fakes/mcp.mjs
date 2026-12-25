// Sahte MCP sunucusu (stdio): biri okuyan, biri yazan iki araç. Açılışını ve çağrılarını verilen dosyaya yazar.
// Kullanım: node mcp.mjs <kayıt dosyası> [bozuk|kalabalik]
import fs from 'node:fs'
import { Server } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'

const [logFile, mode] = process.argv.slice(2)
const log = x => fs.appendFileSync(logFile, JSON.stringify({ pid: process.pid, ...x }) + '\n')
log({ started: true, cwd: process.cwd(), trio: Object.keys(process.env).filter(k => k.startsWith('TRIO_')), token: process.env.DENEME })

if (mode === 'bozuk') {
  // Bağlantıyı reddeder ama kendiliğinden kapanmaz.
  console.error('DENEME ayarı eksik')
  setInterval(() => {}, 1000)
  process.stdin.on('data', chunk => { for (const line of String(chunk).split('\n').filter(Boolean)) { const { id } = JSON.parse(line); if (id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message: 'Açılamadı' } }) + '\n') } })
} else {
  const inputSchema = { type: 'object', properties: { metin: { type: 'string', description: 'İşlenecek metin' } }, required: ['metin'] }
  const server = new Server({ name: 'yanki', version: '1.0.0' }, { capabilities: { tools: {} }, instructions: 'Yankı sunucusu yönergesi.' })
  server.setRequestHandler('tools/list', () => ({ tools: [
    { name: 'oku', description: 'Metni geri verir', inputSchema, annotations: { readOnlyHint: true } },
    { name: 'yaz', description: 'Metni deftere yazar', inputSchema, annotations: { destructiveHint: true } },
    ...Array.from({ length: mode === 'kalabalik' ? 120 : 0 }, (_, i) => ({ name: `arac_${i}`, description: 'Uzun açıklamalı bir araç. '.repeat(40), inputSchema }))
  ] }))
  server.setRequestHandler('tools/call', ({ params }) => {
    log({ tool: params.name, args: params.arguments })
    return { content: [{ type: 'text', text: `${params.name === 'oku' ? 'OKUNDU' : 'YAZILDI'} ${params.arguments.metin}` }] }
  })
  await server.connect(new StdioServerTransport())
}
