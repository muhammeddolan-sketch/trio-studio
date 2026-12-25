import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'

const root = path.resolve(import.meta.dirname, '../..')
/** Paketlenmiş uygulamayı sınamak için exe yolu; boşsa dist/ açılır. */
const exe = process.env.TRIO_EXE

export interface TestApp { app: ElectronApplication; page: Page; dir: string; project: string; errors: string[]; open: () => Promise<void>; restart: () => Promise<void>; close: () => Promise<void> }

interface Options {
  /** Bilgisayardaki gerçek araçlar kullanılır. */
  live?: boolean
  env?: Record<string, string>
  /** Alan adlarının çözümü (Chromium kuralı). Testler internete bağlı kalmasın diye hepsi bu bilgisayara gider. */
  hosts?: string
}

/** Uygulamayı geçici veri klasörü, geçici proje ve sahte araçlarla açar. Araç yanıtları benzetilmiştir. */
export async function openApp(files: Record<string, string> = {}, { live, env: extra, hosts = live ? undefined : 'MAP * 127.0.0.1' }: Options = {}): Promise<TestApp> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trio-e2e-'))
  const project = path.join(dir, 'Deneme Projesi')
  const write = (rel: string, text: string) => { fs.mkdirSync(path.dirname(path.join(project, rel)), { recursive: true }); fs.writeFileSync(path.join(project, rel), text) }
  fs.mkdirSync(project)
  for (const [rel, text] of Object.entries({
    'README.md': '# Deneme\n', 'index.html': '<button class="giris">Giriş</button>\n', '.env': 'GIZLI=1\n',
    'src/Giris.tsx': 'export function Giris() {\n  return <button className="giris">Giriş yap</button>\n}\n', 'src/giris.css': '.giris { color: red }\n', ...files
  })) write(rel, text)
  const state = path.join(dir, 'durum.json')
  fs.writeFileSync(state, '{}')

  const errors: string[] = []
  const launch = async () => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v !== undefined && k !== 'ELECTRON_RUN_AS_NODE')) as Record<string, string>
    const app = await _electron.launch({ ...(exe && { executablePath: exe }), args: [...(exe ? [] : [root]), '--disable-backgrounding-occluded-windows', ...(hosts ? [`--host-resolver-rules=${hosts}`] : [])], cwd: root, env: { ...env, ...extra, TRIO_USER_DATA: path.join(dir, 'veri'), ...(live ? {} : { TRIO_TEST_CLI: JSON.stringify({ file: 'node', prefix: [path.join(root, 'tests/fakes/cli.mjs'), state] }) }) } })
    // Görev sürerken kapanış onay sorar; yanıtsız kalırsa test asılı kalır. Yanıt: Durdur ve kapat.
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
    }, test.project)
    // İlk açılışta v0.2 ayarlarını okuyan gizli pencere de vardır.
    const isMain = (p: Page) => p.url().startsWith('app://')
    let page = app.windows().find(isMain)
    while (!page) { const next = await app.waitForEvent('window', { timeout: 15_000 }); await next.waitForURL(/^(app|file):/).catch(() => {}); page = [next, ...app.windows()].find(isMain) }
    page.setDefaultTimeout(10_000)
    // Testler yan yana pencerelerde koşar. Masaüstündeki gerçek fare sürüklemeyi kesmesin; testin kendi fare olayları doğrudan sayfaya gider.
    await app.evaluate(({ BrowserWindow }) => { for (const win of BrowserWindow.getAllWindows()) win.setIgnoreMouseEvents(true) })
    // Kendi testi dışında kapalı: her yazma görevine bir çağrı daha eklerdi.
    if (!live) await page.evaluate(async () => { while (!('trio' in window)) await new Promise(r => setTimeout(r, 20)); await (window as any).trio.call('settings.set', { key: 'tasks.crossReview', value: false }) })
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    return { app, page }
  }
  const test = {
    dir, project, errors,
    async open() { Object.assign(test, await launch()) },
    async restart() { await test.app.close(); await test.open() },
    async close() {
      await test.app.close()
      // rmSync'in kendi yinelemesi her alt klasörde katlanır; süre burada sınırlanır. Kilit kalırsa test düşer.
      for (const until = Date.now() + 5000; ;) try { fs.rmSync(dir, { recursive: true, force: true }); return } catch (error) {
        if (Date.now() > until) throw error
        await new Promise(r => setTimeout(r, 100))
      }
    }
  } as TestApp
  await test.open()
  return test
}

export async function openProject({ page }: TestApp) {
  await page.getByRole('button', { name: 'Klasör aç' }).click()
  await page.getByLabel('Mesaj', { exact: true }).waitFor()
}
/** Koşul sağlanana kadar bekler; sağlanmazsa test düşer. */
export async function until(ready: () => unknown, ms = 10_000) {
  for (const end = Date.now() + ms; !await ready();) {
    if (Date.now() > end) throw new Error(`Beklenen durum oluşmadı: ${ready}`)
    await new Promise(r => setTimeout(r, 50))
  }
}
interface Call { provider: string; role: string; args: string[]; prompt: string; dispatch: boolean; summary: boolean }
function logged({ dir }: TestApp) {
  const file = path.join(dir, 'durum.json.log')
  // MCP sonuçları da aynı kayda yazılır; onların istemi yoktur.
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').slice(0, -1).map(l => JSON.parse(l) as Call).filter(c => c.prompt !== undefined) : []
}
/** Uzmanlara giden çağrılar: hangi araca, hangi bağlamla gidildi. Ana asistanın dağıtım ve özet çağrıları sayılmaz. */
export const calls = (t: TestApp) => logged(t).filter(c => !c.dispatch && !c.summary)
/** Ana asistanın son yanıt için aldığı uzman sonuçları. */
export const summaries = (t: TestApp) => logged(t).filter(c => c.summary).map(c => c.prompt)
export async function ask({ page }: TestApp, text: string) {
  await page.getByLabel('Mesaj', { exact: true }).fill(text)
  await page.keyboard.press('Enter')
}
export async function resize({ app, page }: TestApp, width: number, height: number, scale = 1) {
  await app.evaluate(({ BrowserWindow }, [w, h, z]) => { const win = BrowserWindow.getAllWindows()[0]!; win.webContents.setZoomFactor(z!); win.setContentSize(w!, h!) }, [width, height, scale])
  await page.waitForTimeout(250)
}
