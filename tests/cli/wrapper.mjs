// Gerçek aracı açar, modelini bu bilgisayardaki sahte uç noktaya çevirir: kota harcanmaz, oturum bilgisi okunmaz.
// Kullanım: node wrapper.mjs [--abone] <model adresi> <geçici klasör> <claude|codex|antigravity> …araç argümanları
import { spawn } from 'node:child_process'
import { locate } from '../../src/main/providers/registry.ts'

const argv = process.argv.slice(2)
// Claude limiti yalnız abonelik oturumunda hemen bildirir; anahtarla çalışırken dakikalarca yeniden dener. Oturum da sahtedir.
const subscriber = argv[0] === '--abone' && argv.shift()
const [url, dir, id, ...args] = argv
// Sürüm, model ve kota sorguları gerçek hesaba gider; burada yalnız görev çalıştırılır.
if (args[0] !== 'exec' && !args.includes('stream-json')) process.exit(1)
const env = {
  claude: { ANTHROPIC_BASE_URL: url, [subscriber ? 'CLAUDE_CODE_OAUTH_TOKEN' : 'ANTHROPIC_API_KEY']: 'sahte', CLAUDE_CONFIG_DIR: dir },
  codex: {},
  antigravity: { GEMINI_API_KEY: 'sahte', GOOGLE_GEMINI_BASE_URL: url }
}[id]
if (id === 'codex') {
  const model = args.indexOf('-m')
  if (model > 0) args.splice(model, 2)
  args.splice(-1, 0, '-m', 'gpt-sahte', '-c', 'model_provider="sahte"', '-c', `model_providers.sahte={name="sahte",base_url="${url}/v1",wire_api="responses",request_max_retries=0,stream_max_retries=0}`)
}
if (id === 'antigravity') {
  const settings = args.indexOf('--settings') + 1
  args[settings] = JSON.stringify({ ...JSON.parse(args[settings]), modelProvider: 'gemini' })
}
const { file, prefix } = locate(id)
const child = spawn(file, [...prefix, ...args], { stdio: 'inherit', env: { ...process.env, ...env }, windowsHide: true })
child.on('exit', code => process.exit(code ?? 1))
