import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { net, session, type WebContents } from 'electron'
import { isPreviewUrl } from '../../shared/text.ts'
import type { AppEvent } from '../../shared/types/domain.ts'
import { isSecret, normalizeRel } from '../projects/safety.ts'

const partition = 'onizleme'

/**
 * Önizleme ayrı bir tarayıcı sayfasıdır (webview), çerçeve değil: çerçevede uygulama yabancı site sayılır,
 * giriş çerezleri gitmez ve kendini çerçeveletmeyen sayfa hiç açılmaz. Oturumu uygulamanınkinden ayrıdır.
 */
export function hostPreview(contents: WebContents, send: (event: AppEvent) => void, resolve: (projectId: string, rel: string) => string) {
  let page: WebContents | null = null
  const own = session.fromPartition(partition)
  const outside = (url: string) => { if (/^https?:/.test(url)) send({ type: 'preview.outside', url }) }

  // Son kapı: adres nereden gelirse gelsin sayfa bu bilgisayarın dışına çıkamaz.
  own.webRequest.onBeforeRequest({ urls: ['<all_urls>'], types: ['mainFrame'] }, ({ url }, done) => done({ cancel: !isPreviewUrl(url) }))
  /** Sunucusu olmayan düz site: proje dosyaları doğrudan okunur, dışarıya kapı açılmaz. */
  own.protocol.handle('proje', async ({ url }) => {
    try {
      const { hostname, pathname } = new URL(url)
      const rel = normalizeRel(decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html')
      if (isSecret(rel) || rel.split('/').includes('.git')) throw new Error()
      const file = resolve(hostname.slice(1), rel)
      const response = await net.fetch(pathToFileURL(fs.statSync(file).isDirectory() ? path.join(file, 'index.html') : file).href)
      const type = response.headers.get('content-type') ?? 'application/octet-stream'
      return new Response(response.body, { headers: { 'content-type': type.startsWith('text/') && !type.includes('charset') ? `${type}; charset=utf-8` : type, 'cache-control': 'no-store' } })
    } catch { return new Response('Dosya bulunamadı.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } }) }
  })

  contents.on('will-attach-webview', (_, prefs) => {
    delete prefs.preload
    Object.assign(prefs, { partition, sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: false, nodeIntegrationInWorker: false, webSecurity: true, safeDialogs: true, disablePopups: false })
  })
  contents.on('did-attach-webview', (_, guest) => {
    page = guest
    const stay = (event: { url: string; isMainFrame: boolean; preventDefault: () => void }) => {
      if (!event.isMainFrame || isPreviewUrl(event.url)) return
      event.preventDefault()
      outside(event.url)
    }
    guest.on('will-navigate', stay)
    guest.on('will-redirect', stay)
    guest.setWindowOpenHandler(({ url }) => {
      if (isPreviewUrl(url)) void guest.loadURL(url).catch(() => {})
      else outside(url)
      return { action: 'deny' }
    })
    // Sayfanın "ayrılmak istiyor musun" sorusu yenilemeyi sessizce durdurmasın.
    guest.on('will-prevent-unload', event => event.preventDefault())
    guest.on('before-mouse-event', (_, { type }) => { if (type === 'mouseDown') send({ type: 'preview.press' }) })
    guest.on('before-input-event', (event, { type, key, code, control, alt, shift }) => {
      if (type !== 'keyDown') return
      if (key === 'F5' || (control && code === 'KeyR')) { event.preventDefault(); guest.reload() }
      else if (control || alt) send({ type: 'preview.key', key, code, ctrlKey: control, altKey: alt, shiftKey: shift })
    })
  })

  return async () => {
    if (!page || page.isDestroyed()) throw new Error('Önizleme açık değil.')
    const image = await page.capturePage()
    if (image.isEmpty()) throw new Error('Ekran görüntüsü alınamadı.')
    return image.toPNG()
  }
}
