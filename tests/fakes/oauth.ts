import { createHash, randomUUID } from 'node:crypto'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { createMcpHandler, Server } from '@modelcontextprotocol/server'

/** Oturum isteyen sahte MCP sunucusu: kayıt, PKCE ve tek kullanımlık yenileme anahtarı gerçek kurallarla denetlenir. */
export async function oauthServer(options: { register?: boolean } = {}) {
  const clients = new Map<string, string[]>()
  const codes = new Map<string, { client: string; redirect: string; challenge: string }>()
  const state = { access: new Set<string>(), refresh: new Set<string>(), deny: false, down: false, seen: [] as string[], served: [] as string[] }
  const issue = () => {
    const tokens = { access_token: `erisim-${randomUUID()}`, refresh_token: `yenileme-${randomUUID()}`, token_type: 'Bearer', expires_in: 3600 }
    state.access.add(tokens.access_token)
    state.refresh.add(tokens.refresh_token)
    return tokens
  }
  const mcp = createMcpHandler(() => {
    const server = new Server({ name: 'uzak', version: '1.0.0' }, { capabilities: { tools: {} } })
    server.setRequestHandler('tools/list', () => ({ tools: [{ name: 'oku', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }] }))
    server.setRequestHandler('tools/call', ({ params }) => { state.served.push(String(params.arguments!.metin)); return { content: [{ type: 'text', text: `UZAKTAN ${params.arguments!.metin}` }] } })
    return server
  })
  const listener = http.createServer(async (req, res) => {
    const url = new URL(req.url!, base)
    const body = Buffer.concat(await req.toArray()).toString()
    const json = (status: number, value: unknown, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(value)) }
    state.seen.push(`${req.method} ${url.pathname}`)
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) return json(200, { resource: `${base}/mcp`, authorization_servers: [base], scopes_supported: ['oku'] })
    if (url.pathname === '/.well-known/oauth-authorization-server') return json(200, {
      issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, ...(options.register === false ? {} : { registration_endpoint: `${base}/register` }),
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none']
    })
    if (url.pathname === '/register') {
      const client = JSON.parse(body)
      const id = randomUUID()
      clients.set(id, client.redirect_uris)
      return json(201, { ...client, client_id: id })
    }
    if (url.pathname === '/authorize') {
      const q = url.searchParams
      const redirect = q.get('redirect_uri')!
      if (!clients.get(q.get('client_id')!)?.includes(redirect) || q.get('code_challenge_method') !== 'S256') return json(400, { error: 'invalid_request' })
      const back = new URL(redirect)
      back.searchParams.set('state', q.get('state')!)
      if (state.deny) back.searchParams.set('error', 'access_denied')
      else { const code = randomUUID(); codes.set(code, { client: q.get('client_id')!, redirect, challenge: q.get('code_challenge')! }); back.searchParams.set('code', code) }
      return void res.writeHead(302, { location: back.href }).end()
    }
    if (url.pathname === '/token') {
      if (state.down) return json(503, { error: 'temporarily_unavailable' })
      const q = new URLSearchParams(body)
      if (q.get('grant_type') === 'refresh_token') return state.refresh.delete(q.get('refresh_token')!) ? json(200, issue()) : json(400, { error: 'invalid_grant' })
      const code = codes.get(q.get('code')!)
      codes.delete(q.get('code')!)
      const proven = code && code.client === q.get('client_id') && code.redirect === q.get('redirect_uri') && code.challenge === createHash('sha256').update(q.get('code_verifier')!).digest('base64url')
      return proven ? json(200, issue()) : json(400, { error: 'invalid_grant' })
    }
    if (url.pathname !== '/mcp') return json(404, {})
    if (!state.access.has(req.headers.authorization?.slice(7) ?? '')) return json(401, {}, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` })
    const response = await mcp.fetch(new Request(url, { method: req.method, headers: req.headers as Record<string, string>, ...(body ? { body } : {}) }))
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()))
  })
  await new Promise<void>(resolve => listener.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`
  return { url: `${base}/mcp`, state, close: () => { listener.closeAllConnections(); listener.close() } }
}
