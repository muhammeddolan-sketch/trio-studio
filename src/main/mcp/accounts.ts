import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  Client, OAuthError, OAuthErrorCode, refreshAuthorization, UnauthorizedError,
  type AuthProvider, type OAuthClientProvider, type OAuthDiscoveryState, type SSEClientTransport, type StoredOAuthClientInformation, type StoredOAuthTokens, type StreamableHTTPClientTransport
} from '@modelcontextprotocol/client'

/** Anahtarları diske şifreli yazar. Uygulamada şifre Windows hesabına bağlıdır. */
export interface Seal { encrypt: (text: string) => Buffer; decrypt: (data: Buffer) => string }

interface Account { client?: StoredOAuthClientInformation; tokens?: StoredOAuthTokens; discovery?: OAuthDiscoveryState; resource?: string }

const waitMs = 5 * 60_000
const ended: string[] = [OAuthErrorCode.InvalidGrant, OAuthErrorCode.InvalidClient, OAuthErrorCode.UnauthorizedClient]
const page = (text: string) => `<!doctype html><meta charset="utf-8"><title>Trio Studio</title><p style="font:16px system-ui;margin:20vh auto;text-align:center">${text}</p>`

export const newClient = () => new Client({ name: 'trio-studio', version: '1.0.0' })

export class SignInNeeded extends Error {
  constructor() { super('Oturum açman gerekiyor. Eklentiler, Bağlantılar sekmesinden açabilirsin.') }
}

/**
 * Adresli sunucularda açılan oturumlar. Trio kendi adıyla kaydolur; araçların sakladığı oturumlara bakmaz.
 * Anahtarlar veritabanına ve arayüze girmez, şifreli tek dosyada durur.
 */
export class Accounts {
  readonly #file: string
  readonly #seal: Seal
  #loaded: Map<string, Account> | null = null
  readonly #refreshing = new Map<string, Promise<void>>()
  #cancel = () => {}

  constructor(file: string, seal: Seal) {
    this.#file = file
    this.#seal = seal
  }

  get #accounts() {
    if (!this.#loaded) {
      // Dosya yoksa veya başka bir Windows hesabından geldiyse oturum yok sayılır.
      try { this.#loaded = new Map(Object.entries(JSON.parse(this.#seal.decrypt(fs.readFileSync(this.#file))))) } catch { this.#loaded = new Map() }
    }
    return this.#loaded
  }
  #save() { fs.writeFileSync(this.#file, this.#seal.encrypt(JSON.stringify(Object.fromEntries(this.#accounts)))) }

  has(key: string) { return this.#accounts.has(key) }
  forget(key: string) { if (this.#accounts.delete(key)) this.#save() }

  /** Bağlantının anahtarı. Süresi dolunca sessizce yenilenir; yenilenemezse tarayıcı açılmaz, kullanıcıdan istenir. */
  auth(key: string): AuthProvider {
    return {
      token: async () => this.#accounts.get(key)?.tokens?.access_token,
      // Aynı anda düşen istekler tek yenilemeyi bekler: yenileme anahtarı bir kez geçer, ikinci deneme oturumu kapatırdı.
      onUnauthorized: () => {
        const running = this.#refreshing.get(key) ?? this.#refresh(key).finally(() => this.#refreshing.delete(key))
        this.#refreshing.set(key, running)
        return running
      }
    }
  }

  async #refresh(key: string) {
    const account = this.#accounts.get(key)
    if (!account?.tokens?.refresh_token) { this.forget(key); throw new SignInNeeded() }
    try {
      const tokens = await refreshAuthorization(account.discovery!.authorizationServerUrl, {
        metadata: account.discovery!.authorizationServerMetadata, clientInformation: account.client!, refreshToken: account.tokens.refresh_token, resource: account.resource
      })
      account.tokens = tokens
      this.#save()
    } catch (error) {
      if (!(error instanceof OAuthError) || !ended.includes(error.code)) throw new Error(`Oturum yenilenemedi: ${(error as Error).message}`)
      this.forget(key)
      throw new SignInNeeded()
    }
  }

  /** Tarayıcıda oturum açtırır. Yalnız kullanıcı düğmeye basınca çağrılır; yeni deneme yarım kalanın yerine geçer, o zaman yarım kalan `false` döner. */
  async login(key: string, connect: (provider: OAuthClientProvider) => StreamableHTTPClientTransport | SSEClientTransport, open: (url: string) => void) {
    this.#cancel()
    const state = randomBytes(16).toString('hex')
    const { promise: answer, resolve, reject } = Promise.withResolvers<URLSearchParams | null>()
    answer.catch(() => {})
    this.#cancel = () => resolve(null)
    const timer = setTimeout(() => reject(new Error('Tarayıcıdan yanıt gelmedi. Yeniden dene.')), waitMs)
    const listener = http.createServer((req, res) => {
      const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost')
      const ours = pathname === '/callback' && searchParams.get('state') === state
      res.writeHead(ours ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', connection: 'close' })
      res.end(ours ? page(searchParams.has('code') ? 'Onay alındı. Bu sekmeyi kapatıp Trio Studio\'ya dönebilirsin.' : 'Oturum açılmadı. Trio Studio\'dan yeniden deneyebilirsin.') : '')
      if (ours) resolve(searchParams)
    })
    const account: Account = {}
    const client = newClient()
    let verifier = ''
    try {
      await new Promise<void>((ready, fail) => { listener.once('error', fail).listen(0, '127.0.0.1', ready) })
      const redirectUrl = `http://localhost:${(listener.address() as AddressInfo).port}/callback`
      const transport = connect({
        redirectUrl, state: () => state,
        clientMetadata: { client_name: 'Trio Studio', redirect_uris: [redirectUrl], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' },
        clientInformation: () => account.client, saveClientInformation: value => { account.client = value },
        tokens: () => account.tokens, saveTokens: value => { account.tokens = value },
        discoveryState: () => account.discovery, saveDiscoveryState: value => { account.discovery = value },
        saveResourceUrl: value => { account.resource = value },
        saveCodeVerifier: value => { verifier = value }, codeVerifier: () => verifier,
        redirectToAuthorization: url => {
          // Adresi sunucu verir: başka bir uygulamayı açtıran bağlantı kabul edilmez.
          if (url.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(url.hostname)) throw new Error('Sunucu güvenli olmayan bir oturum adresi verdi.')
          open(url.href)
        }
      })
      try {
        await client.connect(transport)
        await client.listTools()
      } catch (error) {
        if (!(error instanceof UnauthorizedError)) throw /registration/i.test(String(error)) ? new Error('Bu sunucu yalnız kendi tanıdığı uygulamalara oturum açtırıyor; Trio kabul edilmedi.') : error
        const params = await answer
        if (!params) return false
        if (!params.has('code')) throw new Error(`Oturum açılmadı: ${params.get('error_description') ?? params.get('error')}`)
        await transport.finishAuth(params)
        this.#accounts.set(key, account)
        this.#save()
      }
      return true
    } finally {
      clearTimeout(timer)
      listener.close()
      listener.closeAllConnections()
      void client.close().catch(() => {})
    }
  }
}
