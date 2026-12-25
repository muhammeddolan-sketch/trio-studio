// Gerçek aracı açar, modelini bu bilgisayardaki sahte uç noktaya çevirir: kota harcanmaz, oturum bilgisi okunmaz.
// Kullanım: node wrapper.mjs <model adresi> <geçici klasör> <claude|codex|antigravity> …araç argümanları
import { spawn } from 'node:child_process'
import { antigravity } from '../../src/main/providers/antigravity.ts'
import { claude } from '../../src/main/providers/claude.ts'
import { codex } from '../../src/main/providers/codex.ts'

const [url, dir, id, ...args] = process.argv.slice(2)
// Sürüm, model ve kota sorguları gerçek hesaba gider; burada yalnız görev çalıştırılır.
if (args[0] !== 'exec' && !args.includes('stream-json')) process.exit(1)
const env = {
  claude: { ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: 'sahte', CLAUDE_CONFIG_DIR: dir },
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
const child = spawn({ claude, codex, antigravity }[id].defaultPath(), args, { stdio: 'inherit', env: { ...process.env, ...env }, windowsHide: true })
child.on('exit', code => process.exit(code ?? 1))
