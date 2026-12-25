import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, Menu, net, Notification, protocol, safeStorage, session, shell, type IpcMainInvokeEvent } from 'electron'
import type { AppEvent } from '../shared/types/domain.ts'
import { listBackups } from './database/db.ts'
import { hostPreview } from './integrations/previewPage.ts'
import { createHandlers, dispatch } from './ipc/handlers.ts'
import { isSecret, normalizeRel } from './projects/safety.ts'
import { createStudio, type Studio } from './services/studio.ts'
import { createRequire } from 'node:module'

const here = import.meta.dirname
const origin = 'app://trio'
const imageTypes = /\.(png|jpe?g|gif|webp|svg|ico|bmp|avif)$/i
const testDir = process.env.TRIO_USER_DATA
if (testDir) app.setPath('userData', testDir)
else app.setPath('userData', path.join(app.getPath('appData'), 'Trio Studio'))

const privileges = { standard: true, secure: true, supportFetchAPI: true, stream: true }
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges }, { scheme: 'proje', privileges }])

const csp = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:", "connect-src 'self'",
  "worker-src 'self' blob:", "frame-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"
].join('; ')

let window: BrowserWindow | null = null
let studio: Studio
let quitting = false
let unsaved = 0
let opened = false
let capture: () => Promise<Buffer>

const background = '#141618'
const overlay = { color: background, symbolColor: '#aeb5bd', height: 40 }

function trusted(event: IpcMainInvokeEvent) {
  return event.senderFrame === window?.webContents.mainFrame && event.senderFrame?.url.startsWith(origin + '/')
}

/** Yedekten dönüş, veritabanı kapalıyken yapılır; mevcut dosya kenarda saklanır. */
function applyPendingRestore(dir: string) {
  const marker = path.join(dir, 'geri-yukle.txt')
  if (!fs.existsSync(marker)) return
  const backup = listBackups(dir).find(b => b.name === fs.readFileSync(marker, 'utf8').trim())
  fs.rmSync(marker)
  if (!backup) return
  const file = path.join(dir, 'trio.db')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  for (const s of ['', '-wal', '-shm']) if (fs.existsSync(file + s)) fs.renameSync(file + s, path.join(dir, `trio-geri-yukleme-oncesi-${stamp}.db${s}`))
  fs.copyFileSync(backup.file, file)
}

/** v0.2 ayarları file:// kaynağının yerel deposunda; gizli bir pencereyle okunur, silinmez. */
async function importLegacy() {
  if (studio.settings.get('ui.imported')) return
  try {
    const file = path.join(app.getPath('userData'), 'projects.json')
    if (fs.existsSync(file)) {
      const folders = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (Array.isArray(folders) && studio.projects.importLegacy(folders)) {
        const first = studio.projects.list().find(p => !p.missing)
        if (first && !studio.settings.get('ui.lastProject')) studio.settings.set('ui.lastProject', first.id)
      }
    }
    const reader = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } })
    try {
      await reader.loadURL(pathToFileURL(path.join(here, 'eski.html')).href)
      const motion: unknown = await reader.webContents.executeJavaScript("localStorage.getItem('trio-motion')")
      if (motion === 'on' || motion === 'off') studio.settings.set('appearance.motion', motion)
    } finally { reader.destroy() }
  } catch (error) { console.error('Eski ayarlar okunamadı:', error) }
  studio.settings.set('ui.imported', true)
}

function serve(request: Request) {
  const url = new URL(request.url)
  const respond = async (file: string) => {
    const response = await net.fetch(pathToFileURL(file).href)
    const headers = new Headers(response.headers)
    headers.set('Content-Security-Policy', /\.svg$/i.test(file) && !file.startsWith(path.join(here, '..', 'renderer')) ? "default-src 'none'; style-src 'unsafe-inline'; sandbox" : csp)
    headers.set('X-Content-Type-Options', 'nosniff')
    return new Response(response.body, { status: response.status, headers })
  }
  try {
    const parts = decodeURIComponent(url.pathname).split('/').filter(Boolean)
    if (parts[0] === 'dosya' && parts[1]) {
      const rel = normalizeRel(parts.slice(2).join('/'))
      if (!imageTypes.test(rel)) return new Response(null, { status: 403 })
      return respond(studio.files.absolute(parts[1], rel))
    }
    if (parts[0] === 'ek' && parts[1] && parts[2]) return respond(studio.attachments.path({ id: parts[1], name: parts[2], kind: 'image' }))
    const rendererDir = path.join(here, '..', 'renderer')
    const file = path.join(rendererDir, parts.join(path.sep) || 'index.html')
    if (!file.startsWith(rendererDir + path.sep)) return new Response(null, { status: 403 })
    return respond(file)
  } catch { return new Response(null, { status: 404 }) }
}

/** Trio açık kaldığı sürece yeni sürüme bu aralıkla bakılır. */
const updateEvery = 3 * 3_600_000
let ready: { version: string; install: () => void } | null = null

/** Açılışta ve düzenli aralıkla bakar. İnen sürüm "Güncelle" düğmesiyle hemen, basılmazsa kapanışta kurulur. */
function watchUpdates() {
  if (!app.isPackaged || testDir) return
  const { autoUpdater } = createRequire(import.meta.url)('electron-updater') as typeof import('electron-updater')
  const enabled = () => studio.settings.get('general.autoUpdate')
  let told = false
  const check = async () => {
    if (quitting || !enabled()) return
    await autoUpdater.checkForUpdates().catch(() => {}) // Hata olayı aşağıda işlenir.
  }
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = enabled()
  studio.bus.on(event => { if (event.type === 'settings') autoUpdater.autoInstallOnAppQuit = enabled() })
  autoUpdater.on('error', () => {
    // İnternet kesikken her denemede uyarmasın: açılış başına bir kez.
    if (!quitting && !told) send({ type: 'toast', kind: 'error', text: 'Güncelleme alınamadı. Birkaç saat sonra tekrar denenecek.' })
    told = true
  })
  autoUpdater.on('update-downloaded', ({ version }) => {
    if (quitting || ready?.version === version) return
    ready = { version, install: () => {
      // Kurulum başlatılamazsa Trio kapalı kalmasın.
      autoUpdater.once('error', () => { app.relaunch(); app.quit() })
      autoUpdater.quitAndInstall(true, true)
    } }
    send({ type: 'update', version })
  })
  void check()
  setInterval(check, updateEvery)
}

function createWindow() {
  const stateFile = path.join(app.getPath('userData'), 'pencere.json')
  let saved: { width?: number; height?: number; x?: number; y?: number; maximized?: boolean } = {}
  try { saved = JSON.parse(fs.readFileSync(stateFile, 'utf8')) } catch {}
  opened = true
  window = new BrowserWindow({
    width: saved.width ?? 1360, height: saved.height ?? 860, ...(saved.x !== undefined && saved.y !== undefined ? { x: saved.x, y: saved.y } : {}),
    minWidth: 480, minHeight: 400, show: false, backgroundColor: background, title: 'Trio Studio', titleBarStyle: 'hidden', titleBarOverlay: overlay,
    webPreferences: { preload: path.join(here, '..', 'preload', 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, webviewTag: true }
  })
  const { webContents } = window
  const zoom = () => {
    const scale = studio.settings.get('appearance.scale')
    webContents.setZoomFactor(scale)
    window?.setTitleBarOverlay({ ...overlay, height: Math.round(40 * scale) })
  }
  window.once('ready-to-show', () => {
    watchUpdates()
    zoom()
    if (saved.maximized) window?.maximize()
    // Test penceresi odağı almaz: ne çalışan kullanıcıyı böler ne de öbür test penceresindeki sürüklemeyi keser.
    if (testDir) window?.showInactive()
    else window?.show()
  })
  webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  // Hata ekranındaki "Yeniden yükle" dışında gezinme yok.
  webContents.on('will-navigate', event => { if (event.url !== origin + '/index.html') event.preventDefault() })
  capture = hostPreview(webContents, send, (projectId, rel) => studio.files.absolute(projectId, rel))
  webContents.on('render-process-gone', (_, details) => { if (details.reason !== 'clean-exit' && !quitting) webContents.reload() })
  studio.bus.on(event => { if (event.type === 'settings' && !window?.isDestroyed()) zoom() })
  window.on('close', event => {
    if (quitting) return
    event.preventDefault()
    void quit()
  })
  window.on('closed', () => { window = null })
  const remember = () => {
    if (!window || window.isDestroyed() || window.isMinimized()) return
    fs.writeFileSync(stateFile, JSON.stringify({ ...window.getNormalBounds(), maximized: window.isMaximized() }))
  }
  window.on('resized', remember)
  window.on('moved', remember)
  window.on('maximize', remember)
  window.on('unmaximize', remember)
  void window.loadURL(origin + '/index.html')
}

function send(event: AppEvent) { if (window && !window.isDestroyed()) window.webContents.send('trio:event', event) }

/** Vekil sunucu varsa adresi o çözer. Yoksa üç adresten biri bile bulunamıyorsa internet yoktur. */
async function online() {
  if (Object.entries(process.env).some(([key, value]) => value && /^(https?|all)_proxy$/i.test(key)) || await session.defaultSession.resolveProxy('https://chatgpt.com') !== 'DIRECT') return true
  return Promise.any(['api.anthropic.com', 'chatgpt.com', 'www.googleapis.com'].map(host => session.defaultSession.resolveHost(host))).then(() => true, () => false)
}

/** `install`: çıkış yerine güncellemeyi kurar; Trio'yu kurulum yeniden açar. */
async function quit(restart?: () => void, install?: () => void) {
  if (quitting) return
  const running = install || studio.settings.get('general.confirmClose') ? studio.engine.runningCount() : 0
  if ((running || unsaved) && window) {
    const { response } = await dialog.showMessageBox(window, {
      type: 'question', message: [unsaved && `${unsaved} dosya kaydedilmedi`, running && `${running} görev sürüyor`].filter(Boolean).join(', '),
      detail: [unsaved && 'Kapatırsan kaydetmediğin değişiklikler kaybolur.', running && 'Kapatırsan görevler durur. Yarım kalan iş projeye yazılmaz; sonraki açılışta sürdürebilirsin.'].filter(Boolean).join('\n'),
      buttons: ['Kapatma', unsaved ? 'Kaydetmeden kapat' : 'Durdur ve kapat'], defaultId: 0, cancelId: 0, noLink: true
    })
    if (response === 0) return
  }
  if (restart) { restart(); app.relaunch() }
  quitting = true
  // Kapanırken geç gelen hata Electron'un hata penceresini açıp süreci arkada asılı bırakmasın.
  process.on('uncaughtException', error => console.error('Kapanırken:', error))
  await studio.stop().catch(error => console.error(error))
  if (install) install()
  else app.quit()
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (window?.isMinimized()) window.restore(); window?.focus() })
  // Açılışta eski ayarları okuyan gizli pencere de kapanır; ana pencere açılmadan çıkılmaz.
  app.on('window-all-closed', () => { if (opened) app.quit() })
  app.on('before-quit', event => { if (!quitting && studio) { event.preventDefault(); void quit() } })
  // Panoyu yalnız uygulamanın kendi sayfası okur (düzenleyicideki Yapıştır); önizlenen sayfa panoya yazabilir, başka izin alamaz.
  const allowed = (permission: string, { isMainFrame, requestingUrl = '' }: { isMainFrame: boolean; requestingUrl?: string }) =>
    permission === 'clipboard-sanitized-write' || (permission === 'clipboard-read' && isMainFrame && requestingUrl.startsWith(origin + '/'))
  app.on('web-contents-created', (_, { session }) => {
    session.setPermissionRequestHandler((_c, permission, done, details) => done(allowed(permission, details)))
    session.setPermissionCheckHandler((_c, permission, _o, details) => allowed(permission, details))
  })
  void app.whenReady().then(async () => {
    app.setAppUserModelId('com.triostudio.app')
    Menu.setApplicationMenu(null)
    const dir = path.join(app.getPath('userData'), 'veri')
    applyPendingRestore(dir)
    const testCli = testDir && process.env.TRIO_TEST_CLI
    try {
      studio = createStudio({
        dir, indexWorker: pathToFileURL(path.join(here, 'indexWorker.js')), trash: file => shell.trashItem(file),
        seal: { encrypt: text => safeStorage.encryptString(text), decrypt: data => safeStorage.decryptString(data) },
        fakeCli: testCli ? JSON.parse(testCli) : null, home: testCli ? path.join(testDir, 'ev') : undefined, online,
        notify: (title, body, projectId) => {
          // isSupported() Başlat menüsüne bu exe'yi gösteren kısayol yazar; test buna hiç uğramaz.
          // Arka planda açılan pencere küçültülse bile isFocused() true kalabiliyor.
          if (testDir || (window?.isFocused() && !window.isMinimized()) || !Notification.isSupported()) return
          const notification = new Notification({ title, body })
          notification.on('click', () => { window?.show(); window?.focus(); send({ type: 'toast', kind: 'info', text: `${title}: ${studio.projects.get(projectId).name}` }) })
          notification.show()
        }
      })
    } catch (error) {
      dialog.showErrorBox('Trio Studio açılamadı', (error as Error).message)
      quitting = true
      return app.quit()
    }
    protocol.handle('app', serve)
    const handlers = createHandlers(studio, {
      confirmGit: (folder, operation, branch) => dialog.showMessageBoxSync({
        type: 'question', title: 'Git işlemi', message: operation, detail: `${folder}\n${branch}`,
        buttons: ['Vazgeç', 'Uygula'], defaultId: 0, cancelId: 0
      }) === 1,
      // Ana pencereye bağlı açılır: bağsız kutu pencerenin arkasında kalıp izni verilemez gösterebilir.
      confirmTrust: async folder => (await dialog.showMessageBox(window!, {
        type: 'warning', message: 'Bu projeye tam izin verilsin mi?',
        detail: `${folder}\nKomutlar, silme, push, MCP işlemleri ve Obsidian kaydı yeniden onay alınmadan çalışabilir. Şu anda onay bekleyen işlemler de hemen çalışır. Komutlar Windows hesabınızla çalışır ve proje dışındaki dosyaları etkileyebilir. Genel izin yasakları geçerlidir.`,
        buttons: ['Vazgeç', 'Tam izin ver'], defaultId: 0, cancelId: 0, noLink: true
      })).response === 1,
      pickFolder: async (title, from) => {
        const result = await dialog.showOpenDialog(window!, { title, defaultPath: from, properties: ['openDirectory', 'createDirectory'] })
        return result.canceled ? null : result.filePaths[0] ?? null
      },
      saveText: async (name, content) => {
        const result = await dialog.showSaveDialog(window!, { defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: 'Markdown', extensions: ['md'] }] })
        if (result.canceled || !result.filePath) return null
        fs.writeFileSync(result.filePath, content)
        return result.filePath
      },
      reveal: file => shell.showItemInFolder(file),
      openFolder: folder => { void shell.openPath(folder) },
      openExternal: url => { void shell.openExternal(url) },
      capture: () => capture(),
      info: () => ({ version: app.getVersion(), electron: process.versions.electron, node: process.versions.node, packaged: app.isPackaged, update: ready?.version ?? null }),
      restart: prepare => quit(prepare),
      update: () => {
        if (!ready) throw new Error('Hazır güncelleme yok.')
        return quit(undefined, ready.install)
      },
      unsaved: count => { unsaved = count }
    })
    const reply = async (event: IpcMainInvokeEvent, run: () => unknown) => {
      if (!trusted(event)) return { ok: false, error: 'Yetkisiz istek.' }
      try { return { ok: true, value: await run() } } catch (error) { return { ok: false, error: (error as Error).message } }
    }
    ipcMain.handle('trio', (event, channel, input) => reply(event, () => dispatch(handlers, channel, input)))
    // Bırakılan dosya projedeyse yolu, değilse içeriği eklenir.
    ipcMain.handle('trio:drop', (event, paths: unknown, projectId: unknown) => reply(event, () => {
      if (!Array.isArray(paths) || paths.length > 20 || paths.some(p => typeof p !== 'string' || !path.isAbsolute(p))) throw new Error('Geçersiz dosya.')
      const root = typeof projectId === 'string' ? studio.projects.get(projectId).path : null
      return (paths as string[]).map(file => {
        const inside = root && !path.relative(root, file).startsWith('..') && !path.isAbsolute(path.relative(root, file))
        const rel = root ? path.relative(root, file).replaceAll('\\', '/') : ''
        if (inside && isSecret(rel)) throw new Error(`Gizli dosya eklenemez: ${path.basename(file)}`)
        if (inside && !imageTypes.test(file)) return { path: rel, attachment: null }
        if (!fs.statSync(file).isFile()) throw new Error('Klasör eklenemez.')
        return { path: null, attachment: studio.attachments.add(path.basename(file), fs.readFileSync(file)) }
      })
    }))
    studio.bus.on(send)
    await importLegacy()
    studio.start()
    createWindow()
  })
}
