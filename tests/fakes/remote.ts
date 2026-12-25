import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { createMcpHandler, Server } from '@modelcontextprotocol/server'
import { closers } from '../helpers.ts'

/** Adresli küçük MCP sunucusu. `heard`: gelen isteklerin X-Anahtar başlığı, `served`: çağrılan araçlar. */
export async function remoteServer() {
  const heard: unknown[] = []
  const served: string[] = []
  const handler = createMcpHandler(() => {
    const server = new Server({ name: 'uzak', version: '1.0.0' }, { capabilities: { tools: {} } })
    server.setRequestHandler('tools/list', () => ({ tools: [{ name: 'sor', inputSchema: { type: 'object' } }, { name: 'sil', inputSchema: { type: 'object' } }] }))
    server.setRequestHandler('tools/call', ({ params }) => { served.push(params.name); return { content: [{ type: 'text', text: `YANIT ${params.arguments!.metin}` }] } })
    return server
  })
  const listener = http.createServer(async (req, res) => {
    heard.push(req.headers['x-anahtar'])
    const response = await handler.fetch(new Request('http://127.0.0.1/', { method: req.method, headers: req.headers as Record<string, string>, ...(req.method === 'POST' ? { body: Buffer.concat(await req.toArray()) } : {}) }))
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()))
  })
  await new Promise<void>(resolve => listener.listen(0, '127.0.0.1', resolve))
  closers.unshift(() => { listener.closeAllConnections(); listener.close() })
  return { url: `http://127.0.0.1:${(listener.address() as AddressInfo).port}/`, heard, served }
}
